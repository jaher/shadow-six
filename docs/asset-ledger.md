# Shadow Six asset ledger

## Passes 27–114 • 26 December 2026 to 2 January 2027

The campaign has 30 missions on master. B00 adds a separate benchmark. All 31 loaded for this inventory. See [coverage by setting and pass](graphics-coverage.md) for the previous work and [material records](materials/README.md) for scans, prompts, physical scale and the bake.

**No family has passed the full photographic review.** Baseline means recorded without a revision in this pass. Open means a defect or missing check remains. A candidate needs matching tactical, shoulder and close views. Verification also needs motion, repeated zoom cycles, preset comparisons and a visual review of the actual mission. A shared improvement never certifies a whole class.

### Find an asset

- [Characters](materials/people.tsv) lists all 130 model IDs plus the Spy's live officer swap. Requested gives the maps observed loading the model or its HD maps. Stage gives the controlled lighting and ground used for that rig. M11, M03, M16 and M15 cover desert, snow, woodland and city. Some rigs are deliberately staged outside their story mission. A dash means there was no recorded request in this inventory.
- [Fire and destruction](materials/fire-register.tsv) lists 257 individual damage candidates. For each map and instance it names the model or simulation key, the check below, whether it needed an event spawn and the frame stem. E06 has only a negative control. See [damage observations](burn-damage.md) for the protocol and limitations.
- [Scene index](materials/scene-index.tsv) groups 5,488 visual files in 1,306 families. One row associates every listed member with the same group and observed mission set. Mesh LODs, image sizes, related material channels, portrait poses and icon densities are grouped. The check for a member is the open class check below, plus the specific character or damage row where present. The 385 unobserved families stay open. The initial and final Hard scene requests are from the wreck control at a34f6b7c. A request can be a preload. Resources embedded in GLBs and bundled procedural materials can appear without separate requests. The new field-grain tile postdates these requests.
- For scripted assets, see also the event vehicles, environmental effects and shader checks below. A recorded wreck or a crowd pose alone does not cover every trigger, outfit, difficulty or weather state. Include different poses and matching camera matrices when revisiting these entries.

### Headgear scale and fit

[Headgear by rig](materials/headgear.tsv) covers the 130 model IDs and the live Spy swap. There are 115 separate headpieces across 16 types, a hood modelled into the diver suit, four uncovered humans and ten animals. A mission request may be a preload. The last column points to the matching local gallery on the capture machine. The open column is a review queue. No row certifies period accuracy or a complete character.

**Pass 30.** The Paris tram driver's original three-quarter image matches the reported PNG byte for byte. The old badge floated in front of the crown and the lower band sat above the forehead. The dome stood 148 mm above his eyes and the peak appeared buried in the crown. Fit the band, visor, cord and badge to the head bone. Use a lower navy crown for transport, a khaki service cap for the colonel, leather for six sergeants and double braid for officers including the disguised Spy. These sixteen models plus the live swap have matched three-quarter, front, profile, wire, shoulder and tactical pairs on Paris, snow and desert stages. The first trial rode high at the back. Lowering it exposed the scalp on short heads, especially `officer_v01`. Fit the rear panels to crown height and ease the brow to clear those corners. The metallic wheel and roundels remain simplified. Check the sergeant's strap adjusters, badge variants, movement and wear on the peak before closing these rows.

**Pass 31.** [M15 street checks](materials/paris-caps.tsv) extend the transport row to the live civilian wardrobe. The guest factory has two direct call sites outside the squad, for walkers and anglers. Both pass through the same wardrobe. Thirteen of 277 kept the old shell. The other 53 tram templates wore berets. Refit all eleven peaked walkers and both peaked anglers and leave their routes and the other outfits unchanged. The identical-camera set covers front, side, three-quarter, shoulder and tactical. The bright reflection on the visor can still distract in full sun, particularly at angler 270. Inspect the exposed skin behind the collar, jagged blue lapel, floating white shirt points and separate knot next. Keep the badge identity and clothing grades open.

**How to read the measurements.** Use millimetres in the exported bind pose. Temple width is twice the largest skin half-width more than 14 mm above eye level, excluding ears, hair and gear. Divide the widest span of the near headpiece by that width. Apex and bottom are relative to the eye line. Depth includes the peak. Peak is the horizontal extension below 54 mm above the eyes past the measured forehead. Far width uses the lower detail shell. These are comparisons between rigs. A brim, visor, headset and steel shell need different allowances. The diver has no separable shell to measure. Next check the high Green Beret drape, the very wide tropical helmet on `afrika_v11` (2.089), steel helmets on `afrika_v06` (2.079) and `rifleman_v11` (2.016), the scalp under `winter_v05` and the narrow cap on `grethe_aux`.

**References.** Compare the crown and peak against the staff photograph on [page 11 of Police Magazine, 1931](https://criminocorpus.org/media/filer_public/68/b2/68b2568d-6802-4a3b-8e72-b1e82d0d5ae4/bilipo_police-magazine_1931_0030.pdf#page=11). Check construction against the [Australian War Memorial service cap](https://collection.awm.gov.au/C103965), [1936 enlisted cap](https://www.ima-usa.com/products/original-german-wwii-1936-dated-regt-marked-army-heer-infantry-em-nco-schirmmutze-visor-cap-by-karl-isken-size-59) and [officer cord](https://www.weitze.com/militaria/34/Wehrmacht_Heer_Luftwaffe_Muetzenkordel_fuer_die_Offiziersschirmmuetze__512934.html). The service cap is a Commonwealth construction comparison. Transport badge identity and unit trim remain unconfirmed. The [transport](materials/sources/tramway.json), [service](materials/sources/service.json), [NCO](materials/sources/ranker.json) and [officer](materials/sources/feldgrau.json) Higgsfield studies guide silhouette and surface treatment only. The game uses generated geometry and the shared material atlas. The four originals cost 0.75 credit each and stay out of the web build.


### Character review

**Pass 28.** The [cast table](materials/people.tsv) now tracks a facial study, a geometry grade, the revision, the next inspection and a local proof address per rig. In the gallery open the indicated roster link and select the view. Every model retains its original stage and the same eight cameras in both builds. The three wire images use the shaded front, three-quarter and profile cameras. The two other views are shoulder and tactical. They show in-game lighting on a fixed staging mark. The field tests use the models actually in each mission.

There are 120 human rigs (9 commando, 99 enemy, 12 guest), 10 animal controls and one extra check of the Spy changing outfit. **Zero final approvals.** All human rows remain open. A shared rest-space edit can improve a group without settling the fit of every variant. In particular, the 12 frontal sources are type studies. Individual profile and three-quarter reference matching remains outstanding. No animal has a new study in this pass.

| Inspection | Revision | Rejected or still open |
| --- | --- | --- |
| Afrika and vehicle crew | Fit the resting mouth opening from opposite lip normals. Seat the lids, narrow the globe edges and move the cheeks and brow. | Reject the wide-open first sculpt. Check the dark mark below one eye on Afrika 10. Nose projection, headset and goggle shapes still vary in quality. |
| Sniper and squad | Shorten the long profile. Fit lips, lids and jaw. Follow the stock with the wrist as it comes up from the sling. | The lip centre kinks on some vowels. The early take stretched the wrist. The revised lift still has a sharp initial bend. Cartridges, spectacle rims and cap peaks need their own geometry. |
| Both Spy outfits | Add a skinned shirt lining, folded collar and tie knot. | Reject the first protruding knot and the second exposed space behind the jaw. The lined collar closes the opening. Review the high edge and its pressure against the chin while aiming. |
| Paris and guests | Use the same moustache and jaw treatment in both render paths. Replace cut-back shirt edges on affected rigs. | The tram driver's outer coat still has sharp steps. Grey hair roots, the scarf and the shoulders need further fitting. |

The local evidence root is `/workspace/graphics-proof/28-portraits/`. The reference sheets and rejected fits are in `sources.html`, `clay.html`, `fitted.html` and `evolution.html`. Use `roster.html` for paired wire and shaded models and `missions.html` for actual missions. `perf.html` lists paired GPU timings. A still cannot verify interpolation, gaze or contact during a turn.

#### Pass 27 baseline

The 120 human models and the officer swap use the near portrait path. The 10 non-human models retain their original materials in this pass. S means skin microstructure, H hair, W wool. These codes in the roster indicate the available material inputs on the rig. The hooded Marine has no exposed hair. The 1.5-credit set is shared. No row has a separate generation charge. The original atlas still supplies complexion, eye and uniform colours. No new human likeness, eye, hand mesh, weapon or animation was generated by Higgsfield.

| Group | Status | Weak evidence and next check |
| --- | --- | --- |
| Sniper, Driver and Driver after the burns | Open | Raised closures use the same coordinates for colour and normals. Cartridge loops still join the leather, the Driver's hat peak needs thickness. Check both wrists through aim and recoil. |
| Green Beret, Sapper, Marine and diver | Open | Hair needs edge strands, the elbow and fingers need silhouette work. Check wet hood, weathered helmet, cuffs, soles and strap pressure. |
| Spy, disguise and live swap | Open | The exposed zigzag below the collar survived an inward skin offset. Reject the offset. Rebuild cloth coverage and check the tie and spectacles through turns. |
| 99 enemies including special officer and crew | Open | Check each eye, nose, ear and beard under its actual helmet. Visors, jacket openings, webbing and the machine gun resting position still read as game assets. |
| Guests and civilian variations | Open | Check necklines, hair length, facial hair, scarves and coat overlap. Paris cap study retains an over-dark fold in the rejected trial. Compare walking pedestrians separately from the manifest poses. |
| Dogs, lions, hens and ostriches | Baseline | Exposed polygon edges in muzzle, mane, neck and beak. Build species-specific fur and feather references and repair silhouettes before grading. |

**Local proof.** Open `/workspace/graphics-proof/27-fibres/index.html` for the varied triptychs, evolution sheets and individual frames. The direct render archive is `~/placement-audit-screenshots/roster27/<Rig>-<view>-<series>.png`. Use tactical, shoulder and close for view, before and after for series. The adjacent JSON records pose, camera, requested rig, draws, triangles and texture storage. The controls use a34f6b7c. Campaign captures at `~/placement-audit-screenshots/cloth27/` and `cloth27ff/` include the M11 grip sequence, M03 snow, M15 pedestrians and M16 squad. Shot names use the mission, preset, view and series. Keep trial1, trial2 and candidate. They contain coarse pores, a discontinuous placket and the unsuccessful throat experiment.

### Fire and damage review

The five review classes are vehicles, structures, props, terrain and aftermath. All remain open, with **zero Higgsfield material changes to fire in pass 27**. The five sources are queued for a separate pass. The stress test destroyed 247 instances. Ten survived that trigger. It did not turn every piece of scenery into a destructible.

| Register check | Instances | Open test |
| --- | ---: | --- |
| fuel | 14 | M11 tanks, M02 depot and M13 quay. Track the support height down from the old roof. Separate fuel smoke from ember beds. |
| deck | 21 | Check boat fires on the actual deck through pitching, sinking and escape. Check ship targets and the waterborne Sunderland separately from rowboats. |
| ruin | 60 | M10 cupola, M11 roofs and artillery, huts and other mission structures. Reject detached masonry, windows and floating sources. |
| hut | 1 | E04 summit hut. Verify the height of the actual cabin and damage mesh. |
| engine | 54 | Ground vehicle, truck and tank fires. Check exhausts, window glow, blown paint and glazing under roll. |
| gun | 30 | Emplacements need local scale, ground contact and the right metal sparks. |
| wing | 3 | Verify separate engine, wing and cabin sources. |
| barrel | 64 | Check compact fuel fire, damaged timber, steel and short-lived lights per site. |
| survived | 10 | Inspect other game triggers, including trains, tram, tank and parked aircraft. Never add damage just to show fire. |

The archive is `~/placement-audit-screenshots/furnace/<series>/<map>-audit-reel-medium/<Frame>-<phase>.png`, with lower-case map IDs. Use full-before and fixed26 for the five phases intact, impact, burn, late and spent. The earlier support survey has 1,290 paired views, including E06. It is a structural control. Each fire revision still needs paired wide, shoulder and close shots, a rejected-study sheet and a clip from ignition to smoulder. Preserve the successful explosion timing and all damage rules.

| Shared effects | Weak point or missing coverage |
| --- | --- |
| Flame, blast core, muzzle and tracer | Verify split tongues, buoyancy, depth edges, recoil visibility and daylight exposure. Keep the existing impact point and explosion sequence. |
| Fuel, steam, debris and smoke | Distinguish hot dark billows, pale ash, mine spray, surface sparks, water and snow. Check the night light pool and distant plume size. |
| Ash, soot, scorched grass and trees | Check decals at slopes, walls, open water, flower beds and collapsed roofs. Audit both isolated and overlapping scorches. |
| Clothing, wooden furniture, crates and Paris roofs | Verify whether a persistent fire exists for each. Where it does, require appropriate material response. Do not invent new gameplay triggers. |

### Scene and material checks

Every member of the scene index inherits its row here. The existing [material and LOD audit](graphics-coverage.md) records the earlier map coverage. Record seams, angle and density outliers, tangents, coarse silhouette, depth intersections, texture residency and zoom transitions with every revision.

| Group | Grade | Next comparison |
| --- | --- | --- |
| characters, portraits | Open | Per-rig table, then all command poses and face panels at UI scale |
| characters/anims, weapons, hand props | Open | Grips, gunstock grain, steel, optics, muzzle alignment, shoulder and wrist deformation |
| models/vehicles | Open | Cab interiors, painted hulls, glass, tyres, undercarriage, keels, wheel spin and contact in motion. Include damaged models. |
| models/buildings | Open | Paris limestone, ironwork, window relief, roof and shops. Check desert ruins, snow trim, interior openings, props and gun sockets. |
| models/bridges | Open | Arch intrados, railing edges, kerbs, deck joints, contact and waterline |
| textures/lib, textures/pavement | Open | Fix block seams, grain alignment and grazing blur at true world scale. Compare stone, cobble, asphalt, timber, grass, mud, snow, ice and sand. |
| terrain, trees, grass and procedural scatter | Open | Bark and root flare, canopy, alpha edges, branches, ground cover, litter, hedges, flowers, vines, fields and desert scrub. Preserve concealment. |
| water, hdri, luts, sky, lighting and post | Open | River foam, rough reflections, shore and wake depth, landscape horizon, fog bands, night exposure and moving shadow boundaries |
| ui, fonts | Baseline | Inspect HUD, indicators, thumbnails and briefing overlays for legibility. Keep typography, identity marks and functional icons exact. |

### The field notebook • pass 32

[Projection audit](materials/field-grid.tsv) covers 30 missions and B00 at 1440 × 900 and 884 × 734 CSS pixels. The control uses the original desktop page of 262.5 × 322.5 px. On the fold, the top bar scales from 1.5 to 1.473 when six or more portraits need room. This changes metres per pixel equally on both axes. The revised columns include the binding and the actual CSS pixels available beneath each roster. The last column is relative to the local graphics gallery. The map used the page edges as world bounds, which overstated north–south distances in Paris by 2.252× and east–west distances in M01 by 2.141×. The new scale fits the outline between the labels. At higher magnification spare paper along the short axis can carry more of the mission.

The chart is generated from the actual terrain and structures. Keep the square grid on paper during play. The regular rule in the dispatch study was a screen-space decoration. No editor grid appeared in the production Paris camera. The sheet has no heading or legend. The narrowest pages retain the sector in place of the longer metre readout. Check the pencil edge, very small partial cells and the dog-ear in `/workspace/graphics-proof/32-map/devices.html`.

| Review | Status | Remaining work |
| --- | --- | --- |
| Chart registration | Improved | Keep the desktop and fold comparisons with click, touch and zoom checks in the gallery. Recheck after changes to page size or projection. |
| Short landscape page | Improved | At small sizes dense unit groups need pinch zoom for separation. The original overlapping right labels remain in the rejected trial. |
| Riverside | Improved | Compare angler 270 with the cap and bank controls in pass 33. |
| Paris park | Open | Revisit the sergeant's spindly trees, sparse crowns and flat grass with the retrieved vegetation studies. |

### The Seine • pass 33

The [shore survey](materials/shorelines.tsv) starts with every mission and B00. Count each water cell once, trace axis-aligned banks and compare the authored water heights and pavement descriptors. There are 443,086 wet cells on 22 maps and 10,525.5 m of cell edges. No missing or duplicated water cells were found.

On each wet map, sample loaded solid horizontal surfaces within nine cells of a water edge. Probe at local cell fractions (0.427, 0.531), inside each projected triangle of at least 0.01 m², from −0.65 to 6.5 m with up to 1 mm of vertical variation. Count depth ties within 1 mm, including hidden pairs. The last three numerical columns give pairs, distinct locations and the largest group of adjacent affected cells. This misses vertical faces, narrow slivers, offset decals and moving objects. The sample is a screening tool. Confirm visibility from play before changing a construction.

| Surface | Grade | Evidence and follow-up |
| --- | --- | --- |
| Quay, four chains | Improved | Paris had 36,525 ties across 17,668 sites, including 33,136 between the two wall systems. Removing the duplicate and cutting rounded boxes to the joint planes leaves zero ties on the quay, 76 elsewhere. Keep the movement comparison with the separate draw controls. |
| Granite and ashlar | Improved | [Material bake](materials/README.md#seine-retaining-wall-and-coping). Two even courses under the granite instead of stretched mortar. The underwater toe still reads as a straight ledge. Check longer runs for repeating stains. |
| Other banks | Open | 81,391 hits across 22 maps after the change. Review 389 potential pairs at 297 locations on 15 maps. Start at M21's outer moat, M04 and M07's jetties, M12's northern wall and M15's kiosks and books. Inspect sloping banks separately. |

Follow a 217 × 15 grid of world positions through 91 frames at each of four angles and two viewport sizes. Across 3,893,613 valid three-frame samples, luma changes above 32/255 which immediately reverse above the same threshold fall from 330,082 to 36. The remaining samples coincide with thin occluders, including the angler and fishing gear. In the tactical wall view alone the RMS step falls from 39.77 to 1.17 on desktop and 40.19 to 1.22 on the fold, with no such reversals. See `/workspace/graphics-proof/33-shore/` for the supplied shot, isolated layers, trials, desktop and fold frames, Firefox repeat, flags and raw scans.

Low on GB10, 1280 × 720, BC7, synchronous pixel readback. Estimated immutable texture storage across the context fell from 628 to 620 MiB. Compare frames at fixed pose, allowing for host contention. No physical fold timing was taken.

| Angle | Calls | Triangles | fps |
| --- | --- | --- | --- |
| Tactical | 688 → 698 | 1,862,874 → 1,819,849 | 35.09 → 51.81 |
| Shoulder | 2,788 → 2,771 | 4,936,505 → 4,868,022 | 23.92 → 28.57 |
| Close | 2,801 → 2,795 | 4,655,749 → 4,653,687 | 24.33 → 22.42 |

### Road wrecks • Pass 34

The [model register](materials/fleet.tsv) lists all 140 vehicle files by family, including 45 burnt variants and the deflated raft. The [31-map register](materials/vehicle-maps.tsv) includes 109 authored vehicle declarations, the spawn candidates, and 155 static library placements. Sixteen are already wrecks when play begins. Models requested are the same Hard observations used for the scene index. The static column associates a placed family with compatible variants requested on that map. A request may be a preload. The registers exclude procedural decoration such as the Paris street fleet from the file count.

| Library | Models | Requested | Maps | Open review |
| --- | ---: | ---: | ---: | --- |
| Cars and motorcycles | 28 | 25 | 27 | Seven burnt finishes improved. Six new sets of lamps and rims. Five families have placed wrecks. Check intact cabs, seats, handles, canopy bows, truck beds and the motorcycle. |
| Armour and gun positions | 28 | 18 | 20 | Five static wreck controls. Inspect tracks, road wheels, castings, welds and gun mounts in motion. |
| Naval | 22 | 18 | 15 | Resolve deck scale, waterline corrosion, running gear, periscopes and wakes on surface craft and both submarines. |
| Railway and tram | 27 | 24 | 10 | Check running gear and glazing on moving and parked stock, buffers, wagon cargo and the railway gun. |
| Aircraft and airfield gear | 35 | 24 | 16 | Check the engine cowling, airfoil thickness, painted panels, wheel contacts, bowser and transport gear. |

**Scope.** M16's opening shot shows the Traction and the overturned staff car. The red tanker is at the opposite end of the map. Compare the street at full size against the two Higgsfield references. The first colour trial obscured the doors and exaggerated mottling. An early roof fold misread padded vertices. A third trial left a polygonal wire outboard of the steel lip. Keep all three rejections visible. The final frame still has square pillar ends, a thin canopy framework, repeated burn colour and a sparse cabin. No whole family meets the photographic bar yet.

**Mapping and distance.** See [bake and sources](materials/README.md#burnt-steel-and-paint). The intact rigs, collision vertices and measurement transforms are retained. Projected wheel radius controls smooth refinement through the existing index bands. In the 540-line reference the stripped wheel's index thresholds are 64.3 and 75 px/m. Refinement opens at 81.4 and finishes at 205.7 px/m. The 60 px/m tactical maximum falls below both thresholds. Two authored vehicle shells share the existing 0.2 s mask transition. Zoom-cycle and handset review remain open.

**Evidence.** In `~/placement-audit-screenshots/garage34/`, append `-before.png` and `-final.png` to the stems in the map register. Each view is a tactical, eye-height or detail framing from the game. The M16 fold controls are in `map-inventory/vehicle34-{before,signed}/m16.png`. The local gallery is `/workspace/graphics-proof/34-coachwork/`. Rigs outside the placed set need event shots. Keep blue shadow tint in the M07 lorry check and watch the ground in M10 where the stripped tyres used to intersect the terrain.

### Mission dispatches • pass 29

The [page register](materials/dispatch/pages.tsv) covers 31/31 loading pages. It lists the subject, source record, individual credits, encoded bytes and changes from `ebd161ab`. Each matched pair lives in `/workspace/graphics-proof/29-dispatch/frames/`. Compare the same 64% terrain event at 1440 × 900 and 884 × 734. The map shows authored landmarks. The world and its moving units do not exist yet. Loading illustrations are separate from the in-game asset grades.

Reject the first Maradah half-track silhouette and the alternate dominated by an armoured vehicle. Use the view over the bonnet with all four rigs. The first two pipe exports had invalid RIFF lengths. The first layout covered the Sapper and the short landscape layout moved transfer figures on top of the map. Keep these visible in the local review. All 31 chosen images cost 10.5 credits, plus 0.75 for the rejected alternate. The 11.25 total is part of the 15.25 already recorded below. No new jobs for recovery.

### Burnt armour • pass 36

Audit all 31 maps using the [spawn register](materials/vehicle-maps.tsv). Of 140 fleet entries, seven road wrecks and now seven burnt armour entries have new finishes. Keep all 14 open for close-range review. The [model register](materials/fleet.tsv) records the outstanding defects. Five burnt armour types occur on the ground in 12 maps. M15 also lists the 251 in its extra library requests. The long III is an alternate and the M10 tank under repair uses the intact F2.

| Subject | Placed | Mobile in mission | Check |
| --- | --- | --- | --- |
| Panzer II F | M04 crossing | M04, M13, M14, M20 | Preserve the submerged deck. Check barrel, exposed drive and open hatch against ice and trees. |
| Panzer III J | M09 | M19, M21 | Check the torn return, wheel contact and dark recess. The protected M19 tank resists the test blast. |
| Panzer IV G | — | M09 ×3, M10 ×5 | Check both track runs, dropped gun, fighting compartment and displaced shoes. Repeated damage is still recognisable. |
| Sd.Kfz. 231 | M10 | M16 | Check grille hinges and buckled wheels. Mudguards and fittings remain simple. |
| Sd.Kfz. 251 | M20 | M06, M07, M11 ×2, M19 ×2 | Examine empty seat frames, dashboard and steering wheel in shade. The floor is still sparse. |

**Framings.** Match camera, time and resolution on the four placed wrecks and 21 mobile subjects. Compare `~/placement-audit-screenshots/armour36/` (placed), `strike36/` (bomb and 24 seconds of simulation) and `reserve36/` (visual-only wreck in the starting position). The reserve images allow inspection where a test bomb ends the mission, crew prevent a shoulder capture or protection stops the hit. They do not demonstrate a kill. Compare `-before.png` and `-final.png`. The gallery at `/workspace/graphics-proof/36-armour/` includes the first dark turret and over-repeated plating.

**Geometry and materials.** At 1.45 display zoom the projected link pitch is about seven reference pixels. A 10% hysteresis band and 0.2 s complementary mask preserve the outline through the transition. Both levels retain the opening, gun angle, tipped rims and dropped chain. The seven near meshes have fewer than 60,000 triangles apiece and their distant versions stay below 6,500. Use a single [burned steel set](materials/README.md#heat-damage-on-armoured-vehicles) in place of separate large paint atlases. The six source images cost 1.50 credits. No change to impact, blast, movement or gameplay measurements.

### Lines of sight • pass 37

The [coverage table](materials/vision.tsv) counts every enemy with a sight profile at spawn, including the two sandboxes. The camera gallery is separate, under `/workspace/graphics-proof/37-vision/`. Keep these two checks distinct.

- **Simulation.** On each build, sample every initial position at 0, 1.72 and 3.44 s of head sweep. Test 21%, 45%, 61%, 87% and 104% of the current far radius at −110%, −74%, −40%, 14%, 71% and 95% of the half-angle. Skip off-map and blocked points. Compare the window and both standing and crawling decisions against `2145af77`. All 3,441 windows and 166,770 sight results agree.
- **Mesh.** Count each of the 83,385 sample locations once if either the presence of the sector or its near band differs from the corresponding standing or crawling test. The CPU check used to accept a span at E01 ct1 rounded to a single point even though the GPU skipped it. Excluding those reduces the count by 41. Changes to the drape account for the remaining net reduction of 22. All 134 remaining disagreements have a different band, block or elevation in the eight samples 25 cm around the point. These include two new cases at M07 e11. Retain the empty windows at six E08 elevated posts on both versions. Review cliffs and walls in M21 and M12 first.
- **Screen.** Compare the M15 market kerb, lamp, boots and river at the three distances, M03 bank against rock and snow, M11 overlapping guards, M07 rails, M16 tree cover, M21 elevated levels, M04 coast and E02 night. The offscreen depth check works in the main view. The magnifier, split canvas and guards with different alert colours still use direct stencil draws. Subpixel glints can persist on small toes and wire. The M15 sentry's hem intersects his legs in a close cutaway. Keep the failed street and snow trials in the gallery.

### Title and front end • pass 38

| Asset and scope | Status | Verification and next check |
| --- | --- | --- |
| Title portrait and field | Improved | [Six retained sources](materials/front). Inspect the brow, sling matte and tank fire from 720p to 4K. The portrait is a cutout and does not upgrade the playable face. Check the rifle edge at high contrast. |
| Snow, crossing, desert and harbour | Improved | Look for the restored half-track and sandbags. Check animated formations and infantry separately. The old ground masks still approximate the edges of the new fine scenery. |
| Main, new user, campaigns, options and credits | Improved | Hit-test Main and Mission Select at five sizes. Try a previous operation, narrow portrait, short landscape and the Exit row. Small settings lists scroll. The folded and cover sizes are browser viewports. |
| In-mission screen and world | Separate | Pause, mission cartography and gameplay share no new campaign controls. The 31 dispatches keep their own key art. Returning to terrain and rock in pass 35. |

Compare the paired captures in `~/placement-audit-screenshots/menu38/`. Use `{desktop,fold,phone,land}-{main,splash,newgame,single,lights,bel,tut,options,credits,first,name,map,main-temperate,main-coast,main-desert}-{before,proof}.png`. Main defaults to snow. The additional `-dgx.png` frames are from GUI Firefox. Earlier attempts and sources stay in `/workspace/graphics-proof/38-front/`.

### Desert ground • pass 39

The [survey](materials/ground.tsv) counts 99 cliff and 158 rock definitions on 31 maps. Each number counts a placement or group, not its individual stones. An unnamed placement uses its zero-based structure index. Some cliffs are built structures. The three terrain cuts are separate. This pass changes five maps. The other 26 have a named check in the register.

| Map | Matched shots on Low | Changed | Still open |
| --- | ---: | --- | --- |
| M08 | 13 | Gravel with rubble and wear around 15 ruined walls, paired wheel marks, ramp shoulders and the cut under the trestle | The red drum sits high. Panel edges in the mud brick, truck canvas, wheel contact and sparse gully floor need work. |
| M09 | 6 | Sand ripples follow changing wind exposure. Gravel comes through in pockets. | The distance loses relief. One inspection camera hits a wall. Keep that frame for diagnosis. |
| M10 | 7 | New airstrip hardpan, ramp, rock face and shoulder spill | The runway edge and wire silhouette are hard. Inspect the aircraft and kerosene drums separately. |
| M11 | 17 | Joined bank, cut into the plateau, continuous wheel wear through the summit and a fan of dust at the toe | The verge still needs erosion, especially by the short vertical returns. Large isolated scree and the straight plateau skyline are conspicuous. The earth probe inside the bank is unusable. |
| M12 | 5 | New exposed ground around existing paths | The waterfront and platform are mostly covered by stone. A dedicated paved-ground pass remains open. |

**Rejected.** Long strata alone resembled timber. The first gravel showed repeated bands at height. Joining the old panels still left sharp triangular patches above the landing. The M08 sandbank had a black edge where its 7 cm return took the vertical rock shader. See the discarded stages in `/workspace/graphics-proof/39-desert/evolution.png`.

**Measurements.** M11's 12 separate supports opened by 0.23–1.02 m at ground level. The continuous cut has no exposed upright boundary. The largest centreline error at 63 samples is 6 mm after the existing 30 mm lift, down from 454 mm. Both pads have support at the four corners. A reverse view exposed a 30 cm lip across the actual tyre path. The visual cut now meets the grade at the top. The earlier strips floated by 5–11 cm. The new track field covers the upper 64 m of the map in one 1,024 × 640 single-channel texture (0.83 MiB with mips), removing a separate draw. The old measurement geometry remains registered. No change to collision, line of sight, digging or trail queries.

**Cost.** On DGX1 in Chromium, Low at 1,280 × 720, alternately render the parent and the patch. Four groups of 30 timed frames per build after warmup. M08 opening 96.2 → 93.5 fps, 261 → 263 draws, 1,239,436 → 1,307,628 triangles, 147 → 150 MiB of estimated texture allocations. Shoulder 63.7 → 64.9 fps, 717 → 719 draws, 2,325,711 → 2,405,183 triangles, 182 → 184 MiB. These include render passes and readback. Fold tests emulate a viewport on the same GPU.

**Proof.** The [maps and packing](materials/README.md#desert-hardpan-and-jointed-beds) use six Higgsfield studies. Compare `~/placement-audit-screenshots/land39/m08-opening-{before,final}.png` and `m11-yard-{before,final}.png`. The same pattern covers each map's opening, shoulder and ground studies. See the gallery `/workspace/graphics-proof/39-desert/index.html` for full frames and tier results.


### Pack clearance • pass 40

[Loadout register](materials/loadouts.tsv) • 130 model IDs. The four field packs attach to the upper spine. Other characters carry different equipment. The late Driver uses a belt bag, the diver wears breathing gear and 58 guards carry a bread bag. Audit those sewn or rigid accessories separately from the field pack. Animals have no human equipment. All appearance grades stay open.

| Wearer | Reproduced | Correction | Remaining check |
| --- | --- | --- | --- |
| M15 Green Beret | Upper arms enter the roll, half the belt pick follows the shovel. | Rebind the entire blade and grip inside the main compartment. Keep the pick on the pelvis. | Paired attack, enemy rifle and arms |
| M03 Sapper | The jerkin and helmet pass through the canvas. | Fit the padded face behind the coat. Curve the heel clear of the belt. | Charge and carried props |
| M11 Sniper | Rifle and scope buried in the pack. A second fade drags the stock through it when getting up. | Bind the sling in the same frame, release outward before rotating forward. | Cheek weld and individual finger contacts |
| M01 Driver | Magazine overlaps the outer pockets, shoulder intersects webbing. | Offset for the drum width. Lift the stock when swapping prone grips. | Forearm and hand contacts |
| M16 Burns | No supplemental field pack. | Leave the late kit alone as a comparison. | Medic bag and cap scale |

**Evidence.** At 20 phases on 28 shared clips the original body intersects both sizes in all 2,240 samples per size. Both slung guns intersect in all 1,120 tests per size. Repeat on the final mesh and stress the two production clip sets, including prone overrides and derived motions, via `PACK_FIT_SAMPLES=40 node tests/unit/run.mjs pack-fit`. This compares triangle surfaces including all three skinned body levels. A separate mixer run covers withdrawal, aim, shoot, reload and the prone handover. Sampling cannot establish separation for every possible blend, GPU-only tailoring, gear inside the body mesh or the two-person knife scene. Reject the first closed loops over the barrel and the early roll that still caught the Sniper's sleeve in a fall.

**Cost.** Keep one assembly per visible wearer, shared by pattern. No added texture or draw pass. Alternating Chromium renders at 1280 × 720 on DGX1, Low, gave M11 tactical 123.5 → 119.0 fps (173 draws) and profile 133.3 → 138.9 (83 draws). M15 tactical 54.3 → 52.6 (697 draws), shoulder 32.5 → 32.9 (2,321 draws). Profile added about 2.7k triangles in M11 and 1.1k in Paris. The same Paris shoulder pass allocated 581 MiB of tracked texture storage in each build. Static GPU readbacks still need a handset check. The alternating samples include the intermediate closed sling, so compare the final captures for its release pads. Actual frame cost varies with streaming.

### Approaches to the plateau • pass 41

[Grade inventory](materials/grades.tsv) covers all 31 maps. Eight have authored grade strips or explicit structure runs. Three straight desert roads improved. Other openings, stair flights, terraced paths and non-walkable ramps are listed separately. A visual control does not count as a fix.

| Cut, crest to foot (x, z) | Width | Largest mismatch with the straight grade | Largest rise in one frame at 30 Hz | Open |
| --- | ---: | ---: | ---: | --- |
| M08 village (14, 30) → (15, 44) | 5 m | 635.5 → 23.1 mm | 400 → 21.3 mm | Long exposed bank |
| M08 gun (66.2, 17.4) → (72, 29) | 3 m | 643.1 → 23.7 mm | 400 → 24.7 mm | Similar sandbags at the crest |
| M10 airfield (73, 49) → (67.5, 64) | 5 m | 374.5 → 25.4 mm | 385 → 27.6 mm | Far wire aliasing |

**Contact.** Sample seven longitudinal lines every 5 cm. Of 6,027 rays into the opaque support, the number more than 5 cm off the intended grade falls from 551 to zero. The new road rolls off over 54 cm at the lip. The first attempt left the old walking jumps. A trial with vertex indices then failed on a change of mesh. Retain the supports on the ankle and toe joints instead. On 1,290 uphill and downhill frames the Green Beret's lowest boot point stayed between 17 mm below and 9 mm above the fitted road, including turns. Check finer tread and boot shading separately.

**Cost.** Same [Higgsfield material set](materials/README.md#desert-hardpan-and-jointed-beds), no additional maps. At 1,280 × 720 in Chromium Low, the first alternating readbacks of M08's village gave 133 → 119 fps, 235 draws, 1.253 → 1.259 M triangles and 149 MiB of tracked texture storage. At the crest 135 → 159 fps, 235 draws, 1.298 → 1.303 M triangles, 150 MiB. M10 from below gave 118 → 118 fps, 427 → 426 draws, 1.363 → 1.400 M triangles and 218 MiB. See `41-ramps/metrics.html` for all presets and the repeat. These are DGX1 measurements. Fold layout is emulated.

**Survey findings.** M11 uses single-piece turns. M14 has a bank of sand. E02 has a raised coping across its paved slope. In E04, check both the heap path and its blocked top edge. In E08 the harbour road and shore stair both have a missing half-metre row in the navigation height field at the landing. Check that change separately against Ansbach's walk and the escape timing.


### Landings and stone staircases • pass 42

The [31-map inventory](materials/grades.tsv) led to E08. Probe the paving in the renderer and the world independently. The holes at both entrances were underneath intact artwork. A walker heading straight for the other side would detour onto a wall or past the rock.

| Place | Observed at b54ed119 | Change and evidence | Remaining review |
| --- | --- | --- | --- |
| E08 coal quay | 10 missing half-metre cells at z 66.25. Two brick walls were passable. | Bridge the missing 40 cm at the head. Match the supports at y 8, the brick tops at 8.8. Measure wheel ruts and crown on 2,005 points. | Long regular courses on the brick sides |
| E08 shore | Six missing cells at z 74.25. A 40 cm rise at each navigation strip. | Support the landing, subdivide the visible run into 40 worn treads. Largest root step in the 30 Hz crossing falls to 30.1 mm. | Small boot errors during the blend onto and off the steps |
| E08 terrace | Cut stone overlapped the side wall. The old descent started partway through the turn. | Hold the turn level up to x 81.5. Seat the rail ends on posts. Probe every tread on three lines. | Jagged distant bluff and repeating brick piers |
| M12 west block | The divider closed the intended approach. A Green Beret approached S1 through its cheek. | Stop both roof walls before the turn. Open the connecting tile. Shorten the line-up at 70° to avoid the outer parapet. Keep the outside wall and solid stair. | Simple stucco and coping, seam where the two roof coverings meet |
| M12 alley | On frame 104 of the Chromium descent the right ankle rose to the hip. The knee reached 5 cm through the rail. | Limit excess heel lift. Guide deep bends forward, including C1 and S6 on the run. Retain the ground check. Compare frames 101–108. | The neighbouring roof and sky in the isolated pose test need the full gameplay lighting pass |

**Surface.** [Setts](materials/sources/setts.json) at 328 px/m and [granodiorite](materials/sources/granodiorite.json) at 356 px/m. Rebuild from the two Higgsfield sources with `python3 docs/materials/cuttings.py`. The sources cost 0 credits on the included lane. Last balance 976.33. Use sRGB colour, linear tangent normals and half-size linear AO and roughness with metal zero. Follow the actual distance along the cut and unfold the treads. Weld the spur. Bury the projection poles under the stones. Six WebPs add 957,036 bytes only on E08.

**Budget.** Seven matched 1,280 × 720 Chromium Low views in alternating order, 840 readbacks per version. Median 8.7 → 8.9 ms (115 → 112 fps), p95 13.9 → 14.4 ms. At the shore landing 174 → 171 draws and 1,404,473 → 1,445,809 triangles. The highest texture allocation in this sample rises from 298 to 301 MiB. These are DGX figures. Fold layout checks use an emulated display. No physical phone timing.

**Routes.** Checkpoint G originally failed after the change. Of four points tested on the terrace, the old corner could not start the climb back out. Three positions won. Use the nearest, (80.25, 86.3), and move the second and third waiting positions 50 cm into the shore cut. E08 wins in 1,689.37 s, then 1,693.50 and 1,692.32 s with jitter seeds 1 and 2. All six objectives, no detections or exposures. No change to guard logic, movement speed, detection rules or timers.

### Winter roof profiles • pass 43

[Mesh and camera register](materials/winter-roofs.tsv). Eight winter missions, 82 library groups in the scene graph, 32 distinct kits. Seven groups in E07 are hidden behind individual alpine buildings. Check their visible shingles separately. The generator covers 35 intact roof kits with 46 sections. Exercise the three additional kits by geometry tests. The chart counts one retained copy of each section regardless of building LOD. All remain open against the photographic target.

| Scene | Defect at 67345533 | Change and checks | Further review |
| --- | --- | --- | --- |
| M03 shed and loft vent | Overlapping snow polygons, dark rings and flat hanging panels | Roll both slopes into one crest. Thicken the sheltered shoulder and add a separate cap over the vent. Of 348 samples on the M03 slates, the 5th, median and 95th percentile depths are 17, 33 and 55 cm in kit space. Check 194 overhang crossings and the far corner of the vent. | The frost reads better in side light. Fine crumb, icicle transparency and the distant skyline remain weak. |
| M01 and M04 timber houses, M05 station, M07 waterfront | Troughs cut black lines through snow. The M04 villa used planar snow on the hips. | Measure the trough at its outer lip. 529 of 1,464 test rays missed a closed return in the first gutter trial. Another 320 had less than 87 mm clearance. All pass after the refit. | Individual gutter brackets and the weatherboard paint need closer material review. |
| M02 and M07 stores, M05 lean-to | Corrugations and sheds looked painted white. | Accumulate above the springing line of the arch. Leave the steep lower corrugations visible. Load the lean-to towards the lower edge. | Examine the window caps, road contact and corrugations at the back. |
| E06 church and timber houses | Shared roofs had a flat coat. The E06 ridge supported a strip of black leaf cards. | Use mission-specific sheets over the main roof and transepts. Hide the leaf cards on the winter instance. | Dormers still use kit materials. Inspect decorative slate seams after the façade pass. |
| E07 summit hotel, four farms, hay barn and chapel | Custom gables replaced the library roofs. A 2 cm ceiling on snow at the edge could never trigger a 12 cm roll. A separate ridge roll floated over gaps. Gable faces pointed inward and both gallery posts crossed the roof. | Follow both shingle planes with one surface. Bank around the flues. Restrict the south thaw to the hotel deck. Close the collar and gables. Fit the rail below the slope, with 11 cm under the planks on all four farms. Test the underside and both lips on the six village roofs. | Check the small roof hoods and onion dome separately. The weatherboards and hotel lettering need work. |
| Other intact roofs | Direct observations did not include every catalogue variant. | Geometry checks include the watchtower, lighthouse and first townhouse row. | The far lighthouse level retains an old snow patch 17 cm above a sampled bearing near the tower. Verify that join in a live placement. Flat walkable bunkers, gates, ruined roofs and most small appendages retain their original covering. |

Rejected trials remain visible in the local gallery. The first had sharp exposed triangular bays. The second still broke the edge. The third closed it but lacked wind relief in the shaded slope. A low camera later caught a narrow view through the vent snow. Carry the verge 52 mm further over the slate. Compare the controls, rolls, contact sheets and original pixels at `/workspace/graphics-proof/43-eaves/`.


### Playback • pass 44

F9 plays the original orders. F8 presents the same run with captions and camera direction. The comparison uses the original E08 crossing at 1×, Firefox on M03 and a fixed 30 Hz presentation clock for both modes on all 30 solutions. The controls measure old pauses. The order and checkpoint reference comes from a fresh run of each solver on the current maps.

| Subject | Before | Change | Still worth checking |
| --- | --- | --- | --- |
| E08 Noor crossing | The free camera still worked during a search for a safe swimming route. | Load the matching orders on demand and swim in real game time. | Custom layouts or rules can still need the live search. |
| M03 opening and M08 village | Reading a chapter stopped the world. It was hard to tell a patrol wait from a stalled clock. | Let the actors and guards continue under the caption. Show a countdown during long quiet gaps. | At manual 1× an actual patrol wait can take minutes. AUTO depends on the time left after drawing. |
| M21 patrol | A repeated wait label cancelled its own time-lapse on each recheck. | Resolve the label once per simulation tick. Slow down for action. | Keep the later Sniper camera independent of this clock. |
| Browser and map variants | The first Firefox run missed an exact key because of rounding. | Quantize the measured spawn and hull fields for comparison. Retain the map layers, settings and seed. | Compare regenerated input lists after scenery, driver or route changes. |

Local evidence in `/workspace/graphics-proof/44-clocks/` includes the rejected Firefox run, pause controls, clocks by mission and the E08 comparison.

### Headless checks • pass 44

| Check | Previous Node | Measured Node | Live browser |
| --- | --- | --- | --- |
| M10 airfield | Sapper died at the dugout, 6 detections, 5 exposures | Win 1,275.40 s | Win 1,275.40 s |
| M14 battery | 600 s timeout at the shed | Win 2,881.93 s | Win 3,302.15 s |
| E06 Easy | Old harbour stamps | Win 1,157.20 s | Ice and shore resampled in the Easy layout |

The test runner reads each updated snapshot only when its checks allow it. M14 reaches all 44 checkpoints with the same kill list. The first timing difference is at F3. Compare the browser runs when reviewing camera timing. Local controls and updated results are in `/workspace/graphics-proof/44-clocks/`. The two new measurements are for Node only and never sent to phones.

### Cabins, camps and railings • pass 45

The [location register](materials/fence-settings.tsv) keeps the setting, material, neighbouring building, placement and reason for each of 174 records. Some records describe several sides or are clipped by doors and larger solids. The [mission table](materials/fences.tsv) identifies the resolved runs, wire hardware and matching camera names for all 31 maps. Compare `~/placement-audit-screenshots/sentry45-checked/<map>-<view>-{before,final}.png` in `/workspace/graphics-proof/45-fences/`.

| Setting | Records | What failed | Revision | Open review |
| --- | ---: | --- | --- | --- |
| Military | 118 | M02 camp and village looked alike. M08 had buried wire, M18 and M20 doubled posts, the iron obstacles used a wood material. | Back boards, bindings, braces and guarded returns at timber camps. Cast feet at full size steel fences. Welded tube joints, supported insulators, rolled steel and continuous mesh coordinates. | Check long, bright wire against snow on a physical Fold. No change to the height of cover or the cuttable spans. |
| Rural timber | 17 | M02 had white pickets in front of logs. Rails missed their bearings on a grade. M16's two broken fences drew as brick. | Rough cleft paling, log bays, braced gate, sloping bearers and bound M03 farm poles. Project the grain along each piece. Winter accumulation rests on top and at the foot. | Close-up tint and knot frequency improved after the first two trials. The timber still shares a small repeat and some end grain shows side fibres. |
| Urban rail | 23 | Iron passed through pier caps. Several carved stone runs were solid blocks or pairs of boxes. | Fit bars to the masonry bays. Turn stone posts in M15, E02 and E08. Retain the raised stair entrances and the stone foot. | Narrow railings can still alias on slow pans. Inspect stone wear with the façade pass. |
| Other boundaries | 16 | The census includes separate balcony, terrace and rock edges. | E03 veranda posts, E07 timber terrace and E08 gate fittings. Keep the original gaps to doors and stairs. | Rock rims and building parapets remain in the terrain and roof reviews. |

**Checks.** All 57 compared placement references matched. The 3,930 lower and upper rail contacts in the timber compounds now seat in the poles. Retain the plan coordinates of 107,955 original wire points in 15,728 paths and 1,240 post contacts. M08's first raised coil missed the ground because the 4 m route datum sits 20 mm above the sand cap. Seat all 22 turns on the cap by the wire radius. Check 421 lifted points, their ties and the ground under them independently of the lower wire. M10's 2,147 elevated points follow the same 20 mm adjustment. End both belts on their last driven posts. The earlier continuations hung 5 m above the scenery beyond the airfield. Constrain the projected shadows to the deck, including after a cut.

**Earlier trials.** Keep the dark knots, over-white poles, missing corner and the initial M08 camera below the shelf in the local review. A locked tripod uses the same near and far planes and transform for each pair. Fold measurements use touch emulation on DGX1.

### Supply cases, casks and drums • pass 46

Use the [inventory and rebuild notes](materials/freight.md), [mission counts](materials/freight.tsv), [scripted groups](materials/freight-scripted.tsv), [library levels](materials/freight-levels-maps.tsv) and [remaining examples](materials/freight-open.tsv) together. Several pickup cases sit among the fixed loads. The 684 named slots include suppressed models and non-cargo scenery. Four distinct reviews follow.

| Setting | Visible defect | Work | Keep open |
| --- | --- | --- | --- |
| M04 and M07 drops, M03 loft, M19 explosive | A solid block with little surface definition. The first snow cover shifted the pickup's reference height. | Braced lids, bindings, snow overhang and steel corners. Retain the collision solids, peaks and names used for route preparation. | Shoulder views of compact charges and hand placement during pickup. |
| M08 fuel yards, M09–M12 depots | Missed supports, repeating drums and bars through shells. | Seat 231 upright drums and six horizontal drums in M08. Recess the ends, vary enamel, plugs and numbers, bear horizontal loads on their hoops. Preserve the checked top of the M10 pile. | Small catches, distant rings, four other stacks and two dump models. |
| M07 and E06 fish boxes, M15 quays, E02 carts | Stripes across the cut, elevated boxes and wheels made of square panels. | Turn the grain at the lath ends, fit stacked cases individually and align the hubs to the road. Change the coil profile while retaining the peak. | Coil still reads smooth under snow. Check post and pier occlusion, the separate M13 cargo row and M15 market stalls. |
| M14 gun stores, M18 canvas, M20 conveyor and M21 supply point | Unsupported groups, missing bearers at coarse zoom, cases passing through the table. | Fit runners and planks, rework the cords, keep sleepers under the drums and fit the bench legs to the stones. | Hard folds in tied ends, partly hidden shelf contents, local roof and door clipping around camera positions. |

**Proof.** See `/workspace/graphics-proof/46-freight/index.html` and `~/placement-audit-screenshots/freight46-checked/<map>-<view>-{before,final}.png`. Keep the failed M07 laths beside the earlier and current wood in `mole.jpg`. Low on DGX1, median of 17 warm renders including pixel readback. The mole went from 9.8 to 11.1 ms at 289 draws, 937,801 → 961,191 triangles and 241 → 242 MiB estimated texture storage. The M15 wide quay went from 19.8 to 19.3 ms, 769 → 759 draws, 1,865,651 → 1,878,467 triangles and 658 → 660 MiB. Fold is a touch viewport on the same machine.

### Field uniforms and the head fit • pass 47

Cross-check the [130 fitted or control rows](materials/proportions.tsv) with the [individual review queue](materials/people.tsv) by model ID. [Measurement method, receipts and remaining risks](materials/proportions.md). Inspect `/workspace/graphics-proof/47-fit/cast.html#<model>` on the capture machine. Each entry has ten matched pairs, including tactical, standing, shoulder, three face lenses and wireframe views. The full image paths follow `~/placement-audit-screenshots/cast47-roster/<model>-<angle>-{before,final}.png`. The six specialists, uniform variants, guards, guests and ten animal controls include one extra live Spy change, 131 entries in all. The roster uses staged actors on M03, M07, M11, M15 and M16. See `cast47-pilot` for additional crops and speech. The camera at the original M03 mark looks through masonry in some full views. The roster keeps a second mark.

| Group | Change and check | Keep open |
| --- | --- | --- |
| 99 enemies, including 71 steel shells | Keep each jaw, ear and hat on one pivot. The number outside the scale review band at runtime drops from 39 to zero. Measure the actual headgear at four levels. | Check a deployed strap, helmet-to-collar fit and the very short heads during close dialogue. |
| 120 humans | Fit the blink creases and mouth corners. Check speech and closed lids with the same lens. | The Sniper and Marine still stretch the jaw while aiming. Hair, skin and lip thickness remain below a photographic standard. |
| Spy, clerk and seven guards | Two Spy bodies, seven enemy templates and one guest have new curved frames, hinge pins, nose pads, ear hooks and translucent lenses. The live disguise uses the Spy’s second body. | Light pickup under a hat, hook clearance through hair and cloth at the officer collar. |
| Colonel and 13 uniformed moustaches | Replace the solid upper-lip patch in the close draw. Inspect both sides while the mouth opens. | The Colonel’s chest, throat and tie still have holes. Check the profile for shallow hair. |
| 8 greatcoats, 8 winter smocks and Schleper | Remove the torn secondary lining from all 51 meshes and tuck the waistband. Follow the planted and swinging knees. | 554 candidate samples in 816 poses, down from 28,340. The largest bounds for walk and fall increased. Keep the five stride failures and deep flexion visible. |
| Stowed equipment | 39,744 weapon-to-helmet checks and 12,432 slung weapon poses. The rifle no longer runs through the clasped hands. | In M03 the diagonal angle exposes the machine gun’s disconnected stock and bipod. Webbing support is missing at some angles. Test hand and weapon changes independently. |
| 10 animals | Controls through the same camera sequence. | Original fur, feathers and eye detail still need a separate pass. |

The previous static coat trial and high-glare lenses stay in `47-fit/trials.html`. `performance.csv` contains frame measurements, draws, triangles and estimated WebGL texture storage. Fitting a body for the first time took 48.0 → 61.7 ms median in the isolated CPU probe. A repeat visit to the same body took 47.4 → under 0.01 ms. The two-body cache releases the graphics buffers on departure. The figures describe one machine and include a first-use stall. Fold captures use a touch viewport on DGX1.


### Following the last stride • pass 48

Run 94 cm in front of a fixed lens, brake for one tick and return to idle. Measure the largest single step of the head joint relative to the moving root through tick 42 at 60 Hz. The 120 human rigs in [the roster](materials/proportions.tsv) also ran two CPU stress cases with the standing correction disabled and with repeated reversals. The ten animals use a separate gait controller.

| Check | Before → current | Follow up |
| --- | --- | --- |
| Short stop on 99 enemy, 9 player and 12 guest rigs | 118 → 0 above 100 mm. The worst head step fell from 467 to 69 mm. | Check boot slip, slope contact and the greatcoat hem over the front knee. |
| Reversals, all 120 | Peak head step 344 → 36 mm. Peak hand step 599 → 89 mm. | Check the bolt hand and slung rifle during a fast draw. |
| M15 e5 and e9 in motion | Head steps 441 → 64 and 424 → 64 mm. Preserve the 0.94 m route, lens and clock at each tick. | The first sentry still moves 208 mm in one frame during the separate rise from prone. Ticks 176–178 show it on both versions. |
| M02 rifle sight in snow | On the same 16 sample points, worst luminance ratio at 60 m versus 14 m fell from 0.981 to 0.813. See `stride/lens/` in the local captures. | Snow and breathing vary in the two views. Check dark scenes too. |
| M03 Sapper, M07 Green Beret, M11 Sniper | Peak head steps 107 → 46, 131 → 42 and 142 → 48 mm. | Trace pack and weapon contacts through the next knife review. |

The local `48-stride/` gallery includes the full run in `frames.html`, `all-people.csv` for the CPU results and `stops.csv` for twelve browser pairs. The 1,280 × 720 DGX1 Low measurements include synchronous pixel readback. M15 tactical took 32.0 → 32.3 ms with 570 draws and 529 MiB of estimated texture storage. The close Firefox view cost 83 → 84 ms with 2,112 draws and 556 MiB. This demanding angle still needs a rendering cost review.

### Arms, webbing and collar fit • pass 49

Use `49-carry/seven-maps.jpg` for the overview and `frames.html` for the full sequences. M00 and M01 use real knife commands at staged positions with the unrelated patrols removed. The portrait and weapon poses are staged in the live mission renderer. Compare ordinary movement in M03, M07, M11, M15 and M16 as a separate check.

| Subject | Evidence and status | Open work |
| --- | --- | --- |
| Green Beret and Marine | Check both approaches against all 99 enemy bodies. M00 rear closest head pivots 106 → 344 mm. M01 front 37 → 340 mm for Green Beret, 27 → 311 mm for Marine. | Fingers on the blocking hand and elbow timing during release. The blade and palm deliberately touch the target. |
| Sniper, Marine and Driver long guns | Recheck stock, cheek and grip on both sides of level, with prone aim and repeated recoil. Lowest M11 Sniper rifle vertex in the browser sequence −165 → +22 mm. | M11 reverse angle shows the inner web of the left strap through the collar. The forward thumb, small fingers and the initial reach from the sling need further work. Inspect M16 Driver too. |
| 74 issued long guns and stowed gear | Share the metalwork. Keep sling deformation and bipod pose local to the wearer. The 79 sampled placements include the 74 rigs plus five repeated mission roles. No sampled kit item crossed a sling, gun or second item after fitting. | The stock still swings quickly. Tension and grip merit another check on interrupted clips and steep ground. |
| MP40 and helmets | The intermediate yaw fix hit both helmet meshes on each of eight models. The outward roll cleared 11,520 poses at 720 samples per direction. | M16 trooper_v00 sleeve crossings fell from 53 to 44 of 66 close frames. Two points got worse. Refit the receiver on tick 110 and the wire butt on tick 178. |
| Sapper, Green Beret, Spy, prisoners and guests | All 120 people complete both rise and descent. No sampled sole went more than 10 mm below the support plane, from 175 of 240 transitions. | The plane test excludes terrain, banks and moving decks. Check the greatcoat over the knee and cloth at the waist. |
| Eight sentries, six officers, Colonel, Spy in uniform and tram driver | New collar facing on all 17. Brass fasteners on two. Chin closure on the Colonel and disguised Spy. Inspect `material-trials.png` for the two rejected UV mappings. | The side profile remains stiff. The Colonel and driver's breast panels still bulge and the patch pockets need better drape. |
| M07 ground view, Low | 91.7 → 87.7 fps, 292 → 289 draws, 1.53 → 1.57 M triangles, 231 → 232 MiB. Lowest MG vertex −350 → +2 mm. | Synchronized DGX1 measurements include frame readback. Check the physical fold separately. |
| M15 e5 street movement, Low | 27.5 → 28.0 fps, 925 → 926 draws, 3.23 → 3.25 M triangles. 536 MiB in both. Rise at tick 178 fell from 208 to 77 mm. | The first part of the drop still moves 109 mm at tick 48. M11 e1 changes heading 45° at tick 74 on both builds. Inspect the full cycle. |

Each measurement has a limited scope. The human roster still needs material, fit and movement review. No photoreal grade is closed by the numeric tests.

### Rivers, ice and reflections • pass 50

Measure the body descriptors both ways using the shore adapter. Across 31 maps, 29 water bodies in 22 maps keep the same shape, wet area and height. The nine other maps have no such body. See [Water](water-pipeline.md) and the local inventory in `/workspace/graphics-proof/50-water/{before,after}.tsv`. The descriptor check covers the list. Only the five missions with photographs below have a visual comparison in this round.

| Surface | Evidence and status | Open work |
| --- | --- | --- |
| M03 dam | Two heights. Through 40 s of drainage at 720p High the peak mirror colour targets fall from 82 to two, 144.14 to 3.52 MiB. Changing quality down and back on the old build leaves the visible water 80 cm high. After the fix all 401 samples follow the drain. Remove the loose winches, rods and centre divider above water. | The rails still step in the half-resolution image. Inspect silhouettes at the lower spillway, the lips of the falls and the remaining side supports. |
| M15 Paris | Match the live launch at the waterline after the replacement boat hides the library mesh. Test 582 waterline sections on the actual hull and cycle the lens through the 14 skiffs. Match the opposite bank, trees, bridge and reflected sky to the eye. | Review the fixed band of shade beneath bridges, the flat arch soffit and the visibility of distant skiffs beyond the eight active cuts. The road pools are at different heights and still use the environment map. |
| M07 sea and inner basin | Compare microscale crust, roughness and scattering at the hull. Keep the bad approach beside the half-track in the gallery. | The shoulder camera intersects the vehicle from one starting position. Check the front and rear corners during zoom. |
| M13 submarine berth, E06 two harbour surfaces | Re-anchor reflections at the hull and quay across tactical and low lenses. The first trial showed a strip of sky at the screen edge under the bridge in Paris and beside the M13 submarine. Move the fade beyond the valid image. | The E06 broken ice has high, dark, vertical sides. The separate geometry needs worn shoulders and thinner wet edges. M13 paint and metal need weathering. |
| M01, M02, M04 | Active snow shelves use the same stable 2.1 m ice grain as M03 and M07. | Inspect seams near the cliffs, slush and shore reflections in play. |
| M00, M12, M16, M18, M20, M21, B00, E03, E04 | The lakes and rivers get bank contact, foam and the corrected lens. M16 has three bodies at one height. | Inspect the M16 joins, M12 docks, E04 slurry, lock entrances and the M21 water gate. |
| M14, M17, M19, E05, E08 | Shared sea shader and plan selection. E05 retains the authored shore setting for both bodies. | Test occupied vessels, storms, crosswind, harbour walls and large hull shadows. |
| M05, M06, M08–11, E01, E02, E07 | No reflective water body. | Review puddles and wet roads separately. |

The field map replaces the 512² RGB data image with a 512² RGBA image. Its transfer size grows from 388,030 to 655,732 bytes. Both use one texture with a full mip chain. The controls include a 40 s dam release and matched stills on DGX1. Texture storage in the stills counts WebGL immutable storage. The mirror figures separately measure RGBA16F colour storage and exclude depth. Fold is an emulated touch viewport on DGX1.

- **Turns.** The still survey precedes a final change to the moving wake. The first repair kept a white ribbon behind the boat. In the last three sequences the filtered surface masks break it up. Check the staged turn at water level and overhead, then an M03 breach. All 480 frame pairs match camera, projection and simulation time. At each end of the launch the calculated mismatch in the reused projection peaks at 12.22 px before correction and below 0.001 px after. This tests the hull transform. The water still distorts the image.
- **Draw cost.** In those High sequences the median frame rate went from 24.4 to 23.3 fps, 43.0 to 38.8 fps and 80.0 to 79.4 fps. On the separate Firefox High bridge profile, adding the mirror costs 4,727 draws and 7.48 M triangles on a refresh frame beyond the 3,967 scene and 915 shadow draws. Review off-water geometry, the fountain and the reflected scene budget.
- **Low.** Two 180-frame visits per version with reversed order. The boat adds 0.3 ms in both visits. The averaged medians for the bridge and bookstall each differ by less than 0.2 ms. The hull shot keeps 2,591 draws, 4.46 M triangles and 592 MiB of immutable texture storage. Fold keeps 2,119 draws, 3.81 M triangles and 605 MiB at 35.6 → 35.5 fps.

### Sniper, rifle and contact • pass 51

The shooter, guide and simulation share the original order. The flight camera temporarily owns the view. The original camera keeps its zoom, shoulder arm, pan target and director. An interrupted aim or a change of view releases the lens. Reduced motion, free camera, fast seek and split-screen keep the existing shorter trace.

| Case | Evidence | Remaining judgement |
| --- | --- | --- |
| Sight | M09 earth, M13 water and M16 masonry in the original glass came from projecting a perspective view onto a ground plane. Compare the same pixel at 2–45 m, with sway, shifted frusta and a moving lens. | The old circular sight remains. Two screen-space rifle trials were rejected for insufficient depth. Build a physical receiver, ocular, stock, bolt and grip with a live lens in shoulder view. Keep the tactical view clear. |
| Rifle | Carry the stock from sling to hand going prone. Seat the No. 4 under the eye and point the barrel with the shot. Check both benches on M14 and M20. Keep the holstered pistol down until the Green Beret draws. | Inspect wrist loading, cuff folds and hand contact in the optical view. The range poses in M11 and M16 are staged. The camera follows the elbow in the two sleeve sequences, differing by up to 5.12 mm between takes. |
| Follow | Trace 72 recorded orders on 18 maps from three views, two screen shapes and two ground models. The 864 returns and 21,048 sampled flight positions pass the lens clearance and frustum checks. The wide M08 test puts the target’s feet outside the guide margin for seven steps. M14 portrait crosses 82° for one sample. Each occurs with both ground models. | Visibility still depends on actual depth. The terrain test flags 302 intervening rays, including tall ledges. The pine at M04 and a parapet on E08 briefly mask the shot. Retain those views for review. |
| Arrival | Keep the victim in the last living pose until the visual round arrives. Blend back to the running fall. Debris, sounds, fuel explosions and damage use the existing clock. M20 originally put the lens beside a rocket. A higher view over tall equipment clears the second blast. | M13 and M20 fuel ignites before the longer visual trace arrives. Holding the live hazard back can hide damage. Review weapon separation and blast landing on slopes next. |

**Evidence.** In the local `/workspace/graphics-proof/51-flight/` gallery compare four guided sequences, eight direct takes and five costume and rifle sequences. The 11 guided shot events and outcomes match their controls. Guided frame times follow the existing pace controller. M20 has one additional draw on return. Compare by world tick using the sync tables. The eight direct takes use a fixed cadence. The CPU test samples camera volume and projection. Pixel visibility needs the rendered controls. Keep the two tests distinct.

### At the eyepiece • pass 52

The tactical pointer, shoulder lens and flight use one world target. In the old shoulder view a disc floated in front of the scene. Two attempts to surround it with a picture lacked depth. Only shoulder aim now puts a physical No. 4 under the eye. Split views and tactical play get no gun, glass or magnification target.

| Case | What was measured | Still open |
| --- | --- | --- |
| Live sight | Ten before/after takes across M04, M09, M13 and M16, including three tactical controls, windowed Firefox, touch sizes and the M09 zoom. All ten matched the game state frame for frame. | A pine crosses the M04 sightline. The M16 alarm cone is particularly bright during the flight. Avoid erasing useful enemy warnings. |
| Grip | Rejected the straight fingers and the gritty skin trial. Compare the underside, guard, crown and support. No intersecting triangles between hands, fingers or gun in the exported pose. All ten distal pads within 2 mm of the weapon at both detail levels. | The right sleeve looks tubular in the isolated model. The posed grip moves with the whole eye assembly. Verify the separate third-person grips through moving aim, reload and contact. |
| Skin | Rest coordinates, nail beds and finger creases on 120 human rigs. Sample M11 Sniper and Marine, M03 Sapper and Green Beret, two winter guards in M07, M15 driver and disguised Spy. | Screen-space highlights on wet skin, stubble, the hairline, cap fit and full costume coverage still need work. Measurements alone do not pass a portrait. |
| Weapons | No. 4, Kar98k, Thompson, MG34, MP40, P38, Luger, Colt and harpoon gun. Use the packed stock and oxide scans on the field guns, plus a recessed, coated lens and visible mounts on the No. 4. | Compare wear on the compact sidearms, straps at oblique angles and the weapon on the ground after a fall. |
| Cost | Two extra draws during shoulder aim. In the first grip trial with contact shading the M09 Fold sample held about 62 fps. M16 High fell from 29.6 to 27.6 fps. Firefox paused 659 ms entering the shoulder camera on a cold run. | First-use compilation, entry and flight spikes need profiling on hardware. Fold is a DGX1 viewport test. Check the frame times separately from the cadence of the encoded videos. |
| Replay | M02 checks 32 checkpoints and fires at 312.367 and 313.467 seconds after restart. Across all 31 maps, 259,380 actor-tick comparisons from startup through tick 180 had no actor, speed, status, RNG or key drift. | The 63 M15 hull cells update two ticks earlier on rewind. All obstacle layers agree from tick three onward, before the first order. |

**Evidence.** Local results in `/workspace/graphics-proof/52-sight/`. Match cameras, motion and timing using the accompanying frames, captures and register. Inspect handle contact in the isolated geometry as well as in play.


### Pass 53 · muzzle to ground

Compare the route of the camera with a fixed view of the same shot. Use the earlier view as the control even where it looks through a tree. The flight comparison matches input and time. Only the stationary observer keeps an identical camera through contact.

| Subject | What changed and what was tested | Still open |
| --- | --- | --- |
| M09 desert, M16 canal, M04 railway | The round leaves a short-lived centre and a broken wake. The camera keeps the original aim point in the frame throughout each shoulder flight. Test the tactical entry and M13 fuel target separately. | The first wake was too bright. The M04 pine still obstructs part of the glass. Thin nearby sprays only, keep trunks and solid branches, and revisit flat snow on the cut ends. |
| Patrols, sentries, crew, officers and heavy weapons | Across 99 rigs and three bands, compare 21,384 probes with posed meshes. Locate steel before the coat, with a separate skin or fabric contact when present. Resolve painted marks at arrival, including deferred playback and the blood toggle. | 597 of 7,128 fixed-height probes grazed the original silhouette. The nearest visual contact was within 69.4 mm. This never redirects a round. Missing rigs keep a fallback. The probe cannot see shader-only displacement. |
| Body and gun | A hit moves the torso, head and arms with the incoming direction. Check weapon release on slopes and beside walls, paired knife work, uphill blast landings and repeated draws between ticks. Measure the moving hand and the final rifle support. | No simulation of torn cloth or ricochet. Tight corridors, stairs, prone drops and repeated rounds on a moving target deserve more angles. Check the shooter's hand around the stock in the next pass. |
| Review | Keep matching images, rejected trials and timing data in `/workspace/graphics-proof/53-impact/`. The only new source is a study of wool lint outside the build. | All classes remain open. A DGX1 fold viewport does not establish phone performance. |

### Sight line and stock fit • pass 54

Compare the same click and clock. The cyan line follows the bore, the gold line the sight and the red ring the expected point of contact in the magnified image. A shoulder sight aligned at range still has physical height above the barrel.

| Subject | Evidence | Still open |
| --- | --- | --- |
| M09 gate, M13 fuel, M04 rail guard, M16 canal | Seven shoulder views, including fold layout and Firefox. On the pilot the aimed point is within 0.01 CSS px of the wire in each. At the start of the flight the projected world muzzle line passes within 2.1 mm of contact. Tactical controls in M04, M09 and M16 retain the field view. | Keep inspecting offsets on moving targets and partially obstructed slopes. The manual shots in M09 and M16 still sound the alarm. Check physical phone frame time separately. |
| M09 mesh, M04 needles | Inspect open and shut gates from both sides. Compare the moving wire, footings and the original invisible collision envelope in three bands. In M04 the magnifier clears a narrow path through sprays around the approved mark. | Watch for crawling on diagonal wires and thin foliage against sky. Revisit cost in the snowy rail yard. |
| Sniper, winter sentry and rifleman | M11, M03 and M16, active and prone. Ray samples cover the walnut grip on both rifles and the sight model. The No. 4 fit checks palm contact at full and reduced budgets. 976 transition samples at 22 cadences cleared the stock in the M16 hand test. | The first kneel trial lost the rifle, the second raised it over the head. Keep both alongside the corrected movement. A later test caught a buried foot. At 60 and 120 Hz the worst front toe clearance improved from −575 mm in the 60 Hz trial to +5 mm at both rates. Inspect the point of the heel and separation at the lower pack. The new contact check still allows a stretched index, straight support fingers and an overlarge thumb. Check lengths, seams and nails through a full draw. Repeat for other weapons. Keep face, cuffs and skin open. |
| Local review | `/workspace/graphics-proof/54-zero/` contains the controls, rejections, measured axes and camera metadata. The reference lives with the [source notes](materials/README.md). | None of these rows certifies all poses or a photoreal finish. |

### Shouldering the rifle and shaping a hand • pass 55

| Subject | Evidence | Still open |
| --- | --- | --- |
| Sniper in play | M09 High at 60 Hz and M16 High at 30 Hz show the transition from the side of the stock, the centre of the optic and the move over the receiver on release. At full aim both project the bore and the sampled target onto the wire within 0.01 px. Check M04 reversals and M09 fold and tactical controls separately. | Inspect the brief handoff between character and eye rig. A draw isolation test traced M16’s aqua paving to the projected vision cone in both flights. Review its opacity from the round camera. Check cold starts separately from the warm captures. |
| Sniper and winter rifleman | M11 trigger, fore-end and hand, M03 guard, M15 reverse angle and M16 prone transitions. Check hand shape on both sight and field meshes. The two payloads grew 628 bytes in total. | The supporting pads still need scrutiny across weapon variants. Check where the sleeve meets the shoulder on the transition into prone. |
| [All human rigs](materials/cast-rigs.tsv) | [Anatomy checks](human-rendering.md) cover 120 humans and ten fingers per rig. The measured nail footprint stays on the intended digit in the bind pose. | The Sniper’s fitted grips use separate coordinate systems. Grethe has angular tips and several resting hands stay tightly curled. The winter rifleman crowds the cheek and the support palm can miss the timber. Keep those grips, nail relief under raking light, eyes and expression open. The unsupported hand grazes the trousers or coat during the prone transitions across all 120 humans. |
| Local proof | `/workspace/graphics-proof/55-rise/` has the controls, rejected trials, films, registered poses and performance records. | The eye moves during the lift. Match on input and tick. For exact camera comparisons use the fixed views. |

### Open hands and the advancing knee • pass 57

| Subject | Measured change | Open |
| --- | --- | --- |
| 120 human rigs | In 23,280 samples the free forearm or hand struck the lower body 3,724 times on the way down and 3,154 times on the way up. The new arc clears every sample. | Check motion through blended transitions, gear and other animations separately. |
| 83 humans using the four shared resting motions | On a 12-point comparison, 492 of 1,968 free hand samples intersected the body or kit. Four of 24 held-bag samples caught the skirt. Both counts fell to zero. | Special poses on the remaining 37 rigs. The fingers still look stiff at some angles. |
| M03 Sapper and rifleman, M11 Sniper and guard, M15 Driver and tram driver, E08 Grethe in both outfits | Compare tactical, shoulder and detail views in `/workspace/graphics-proof/57-palm/`. See `contacts.csv` for all 120 rigs and [human rendering](human-rendering.md) for repeatable checks. | Sniper’s rifle transfer, cuff fit and belt need further work. Skin and cropped hair are still below the reference. |

### Belt cases • pass 59

| Subject | Result | Open |
| --- | --- | --- |
| Sapper • M03 snow, M11 plateau | The thigh broke through the cover in 14 of 35 poses. The revised case stayed clear in 35 of 35. Follow both belt loops when he drops and rolls. | His separate right holster still catches a bent leg. The high haversack can lift off the jerkin. |
| Driver and Burns • M11 and M16 | Six of 35 poses per outfit exposed cloth through the white case. No exposed cuts on the second pass. The first trial had no physical belt loops. | The concealed back seam rests on the hip. Check the holster and the rifle in rapid interrupted transitions. |
| Control and motion | The 120 Hz stand, prone, crawl and recovery sequence cleared the case fronts in 846 frames. Compare M08 on a fold viewport, the M03 sentry and E08 Tonino. | A staged pose tests kit in mission light. A raw jump straight from run to crawl can swing the stock across the belt. Verify action blends separately. |

Open `/workspace/graphics-proof/59-belts/index.html` for the paired poses, first trial, source references and measurements. The [loadout register](materials/loadouts.tsv) covers the other rigs. Keep them open until their own views pass.

### Winter light • pass 60

| Maps and surface | Evidence | Still open |
| --- | --- | --- |
| M01, M02, M03, M04, M05 and M07 ground | Separate sunlit grains from diffuse powder. Look along the ground and across tracks, with the eye level, raised and lowered. | The M03 hardstanding meets loose snow in a line in the lowest view. The loading ramp has a dark strip under the nose. |
| M03 and E07 roofs and props | The existing rounded eaves keep their profile. Compare both faces of the roof under blue skylight. The paved yard and roofs use the same colour, normal and packed data maps. | The material on thin slats cannot add a snow lip. Inspect the van near the E07 hotel at wheel height. |
| E06 inlet, M03 ice and mountain sky | The wet sheet, footprints and crystals share the ground lighting. A warm inner rim fades out to blue around the sun through thin cloud. | Refraction through thick, cracked ice is still approximate. |
| Air over the winter maps | Fade each flake by view depth and the edge of the weather volume. Lift the powder in gusts using a terrain height field of at most 128 KiB. Keep clear weather clear. | The field follows the ground. It does not model flakes settling on a moving character or a roof. |
| M04, M07 and E06 rails | Keep the siding, slipway and berth controls with the winter series. | Rail heads, sleepers, bridge approaches and ballast require their own cross sections. |

The local gallery at `/workspace/graphics-proof/60-snow/index.html` pairs frames with 52a97baf. Check the relative size of the flakes in motion. In the diagnostic M03 walk a sentry shoots the exposed commando. Both runs follow the same camera, pose and time for all 216 frames. This staged walk is separate from the solution.

GB10 Chromium with synchronous readback, 45 measured frames per still after warmup. The M03 shoulder view on High measured 65.8 → 65.4 fps, 435 draws, 2,144,297 triangles and 433 MiB of texture allocations on both builds. Low on the emulated fold measured 103.1 → 109.9 fps, 325 draws, 1,500,999 triangles and 238 → 239 MiB. E07 tactical High fell from 106.4 to 93.5 fps at the same 435 draws, 1,417,848 triangles and 474 MiB. Recheck the cost in motion. These measurements include the wait for the GPU and exclude the cost of saving the image. They do not predict phone frame rates.

**Debug select.** Open Winter rendering under `?debug`. The switches reset on reload. Accumulation affects the prop coating and packed paving, not the permanent roof geometry. Deformation and Refill control visible prints. Neither changes the track records a patrol can query.

### Winter railways • pass 61

The [control survey](materials/rail-control.tsv) records 28 runs and 13 edge extensions in 12 maps. The lengths and head heights describe the input, including the old bridge’s 0.46 m head. The winter changes apply to three maps. The survey includes the eight winter maps in pass 60 and the rest of the 31-map roster. It is a presence check, not a claim that the other 19 maps had track work.

| Setting | Problem in the control | Current treatment and open work |
| --- | --- | --- |
| M04 main line, goods sidings, three approaches outside the boundary | 577 rail samples buried. A break of about 1.29 m at each end of the bridge. The branch doubled some faces. | Fit the running edges to both deck ends. Ease up over 16 m and share steel through the points. Hold the deck at 0.4 m and its rail at 0.56 m. Look again at the straight girder faces, bridge abutments and rock cut from below. |
| M04 engine, tender, trolley and trailing cars | The BR 52 sat about 57 mm too high on the grade. The far cylinder end collapsed to one triangle. | Seat each axle independently of the simulation root. Match the rod bearings. The rotating tyres stayed within 1.51 mm near and 6.05 mm far in a 25 mm sweep. Recheck distant wheel spokes against the changing sky. |
| M07 curved slip rails | A solid white cover buried the timber and steel even beside the sea. | Drift powder against the rail foot. Leave the running band polished and let the cover break up over the sleepers. The slip edge still needs a wet slush transition. |
| E06 yard, four runs, extension and moving link | A siding curved up to 513 mm away from the parked wheels. The link head stood 60 mm proud. Flat discs, no wagon floor and striped siding under the boiler. | Set the siding straight to the last axle. Bring the lowered link to 0.16 m. Fit the crew steps, tank, lamps, coupled wheels, screw link, floor and springs. Retain the drop into the harbour. The cab glass still has limited depth. |
| M06, M17, M19, M20 and E04 | Ballast, truss, mine track, incline and unfrozen extensions | Retain the dry profile. Review end stops and points in their own settings. |
| E02, M13, M16 and E08 | Paving, embedded tram rail and lightweight trolley line | Keep their own construction and gauge. Review paving contact and wheel seats separately. |

Use the air and snow controls to inspect the loose powder. The control and the changed scene share the same wind seed. In M04 an apparently detached chip over a tie was an opaque-looking corner of a wind particle. Down at axle height, the streak now fades towards its tail and on approach to the eye. The surface reads the existing boot and tyre impression field.

Open `/workspace/graphics-proof/61-rail/index.html` for the paired controls, trials, sources and results. The three [included studies](materials/README.md#pass-61--winter-railways) guided modelling. There is no full-size photo in the game download. The indexed turnout and sampled profile saved 8.7 MB of M04 vertex and index buffers relative to the first rebuild. The comparison with the original release is in the capture table.

### Smock and gaiters • pass 62

In M02 the holes under the rifle were the trousers showing through the back of the smock. Search all 120 human bodies for the same trouser and anklet construction. Six wearers share it. Check the others separately, including McRae's two separate trouser legs. See the [two costume studies](materials/README.md#pass-62--field-uniforms).

| Wearer and control | Evidence | Limits and follow-up |
| --- | --- | --- |
| Sniper, M02 | Lengthen the rear vent, take in the upper leg and separate the hem, rear seam and wool fold from the cotton webbing. In the original shoulder projection 154 tan samples showed through the seat and 46 through the gaiter. Both counts now reach zero. | Keep the split for the running stride. The front still opens high and the belt pouch needs softer corners. |
| Green Beret, M02, M03 and M15 | Two islands of uncovered shin showed under the cuff during the drop. Omit 16 unused faces per mesh, retaining all original vertex numbers. Sight through the patch to the leather and webbing. | The cloven toe comes from the shape of the source boot. Review the last, welt, laces and the underside in the next footwear pass. |
| Sapper, M03 | Fit the right thigh under the short jerkin in the run. The high mesh lost 13 crossing segments at run phase zero. | Check the low front fold separately. Review the pack at ground contact. |
| Marine, M16 | Bring the wool over the ankle and ease a long diagonal on the inside shin. Check the middle mesh independently. | Review the inner heel and stance with the boat. The diver wears a different suit. |
| Driver and Burns, M02, M11 and M16 | Keep both trouser ends inside the webbing at all four levels. Compare the desert dust against wet snow. | Check the tongue and inner cuff from below, particularly in the crawl. |

Keep the six silhouettes under review. The [pose check](../tests/unit/trouser-fit.test.mjs) covers the rear garment and ends of the trouser legs. Its dense run uses `TROUSER_STEPS=48` for 10,368 poses. A separate 16-action sweep found all 538,080 trouser-end rays covered. Of 396,000 rays from the upper boot, 235 missed the anklet. Other surfaces can still cover that direction. Inspect the open underside and tongue in the footwear work.

A discarded front extension raised the prone torso by up to 40 mm. Preserve the panel that rests on the ground. Of 63,360 matrices compared over 960 poses, only the Sniper's grounded legs change, up to 4.71 mm at the right foot. Unit roots, hands, torso and rifle match the originals. No new material, texture or draw. The two studies remain in documentation. The six cached fits took 0.84–2.72 ms each at the median on Node 24, with a 40.61 ms first call.

Controls and final frames are in `~/placement-audit-screenshots/stitch62high{m02,m03,m11,m15,m16}` and `stitch62lowfold{m02,m03,m11}`. Use `fit62high`, `fit62low` and `dgxfit62low` for the original M02 start and `/workspace/graphics-proof/62-outfit/` for the paired gallery.

### Load and recovery • pass 63

Of 130 cast models, 120 are human. Four use the affected field pack. Burns wears a different kit. The [construction study](materials/README.md#pass-63--pack-and-sling) informed the curve and compression. Record each contact in world metres against the local surface, including the bridge deck. For the brace tests use the original, medium, distant and subdivided bodies.

| Wearer | Matched view and measurement | Still open |
| --- | --- | --- |
| Sniper | M02 on his back and rising. The pack and No.4 now clear both the coat and snow in the side view. M11 checks the strap against the same uniform on sand. | His right hand brushes the pack while retrieving the rifle in 20 poses. Inspect wrist rotation in the crawl. |
| Sapper | M03, the case rests on its pockets. The drop used to put the pack 191 mm into the ground. | Stiff bottom corners and a short front fold. |
| Green Beret | M03 and M15. The shovel limits compression to 2.5% of the pack depth. The M03 hold clears the surface by 7.4 mm. | A fingertip can dip 10 mm on a lateral impact. Check the arch of the back against the rigid shovel. |
| Driver | M11 overhead and at sand level. The medical case and the slung Thompson rise with the back. | Both long guns are still hidden by the original fall before they return on standing. Review the sling through that whole interval. |

Check the [folded straps](../tests/unit/pack-webbing.test.mjs) and [support and release](../tests/unit/pack-ground.test.mjs). A sweep of 12,960 strap poses kept the load attached. A separate 960-pose survey found no change to the 63,360 original bone transforms. Each pair adds 440 triangles to the native high body, 104 at each lower budget and 1,760 after close subdivision. Both ground marks share the existing contact pass.

Across 3,440 simulated blast frames in four directions, the lowest pack point remained 5.2 mm clear. Of 1,728 high-detail pack and wearer triangle checks, none crossed. A second sweep over level ground, a slope and a rise found 1.1 mm minimum clearance across 7,344 timed frames. This measures packs. On some face-down falls, other cloth still brushes the ground by 24 mm and boot tips by 11 mm. Reject the rigid neck, the lifted stock and the first arm correction with 46 contacts in 730 recovery frames. The revised rise has zero such contacts with the stock at least 8 mm clear and sling stays at least 2 mm clear.

M15 Low shoulder in a fold-sized Chromium viewport went from 52.9 to 51.8 fps at 788 calls, 3,024,234 to 3,027,754 triangles and an estimated 620 MiB of textures. M03 High tactical held 307 calls and 433 MiB at 1,988,399 to 1,988,815 triangles. These are short desktop measurements. See `/workspace/graphics-proof/63-pack/` for controlled poses and the game cameras.

### Passing the rifle • pass 64

The Sniper and the two Driver variants change pose. The other issued sleeves share the new wool finish and empty hands share a gentler thumb curl. Compare the [two construction studies](materials/README.md#pass-64--taking-the-weight-of-the-rifle) with the matching gameplay cameras and the controlled cast takes on M02, M03, M11 and M16 in `/workspace/graphics-proof/64-grip/`. The two fits on the Thompson are independent of the Sniper’s pressure maps.

| Subject | What changed and how to reproduce | Still open |
| --- | --- | --- |
| Sniper | M11 and M02. Start crawling and tap aim for one tick at 60 Hz. The next right and left palm steps on 8c31503f were 427 and 446 mm. Now they measure 1 and 18 mm. Keep the previous hand load when a new order interrupts the draw. | A long strip of skin still shows under the magazine at full reach. Review the chest strap when the torso rolls and twelve early free-hand skin contacts before taking weight. |
| Driver and Burns | M11 standing, M16 prone. Moving the support palm 55 mm backwards to reach a fixed handle put the thumb inside the drum. Lead from the shoulder. Test the trigger grip, front grip and reversed carry against the detailed weapon. In those three reference fits each model went from 2,834 intersecting triangle pairs to zero. Each digit comes within 3 mm. | Check moving hand contact at intermediate detail levels. The cuffs and knuckles still look stiff under direct sun. Burns shares the tests. The Driver appears in the gallery. |
| Sleeves and stock | Open the hand and roll it around the fore-end. Keep the folding lip of the cuff on the same wrist path. Check the butt plate against the tunic during the recoil and crawl. The tactical No. 4 uses the rounded stock with its own UV seam. | The two-link cloth solve follows the wrists. The rest of the jacket still follows the rig. At present the sling disappears during part of a blast fall. |

Reject the twisted wool and the gap at the inside wrist. The fitted support sleeve cleared its own surface and the head, chest, rifle, visible wrist and opposite arm in 272 sampled transfers at 24, 30, 60 and 180 Hz. The rapid release and fixed handle tests both fail against the previous source and pass on this revision.

M11 High, 49 staged Chromium pairs, medians of 101 to 101 fps, 404 draws, 2,169,398 to 2,169,878 triangles and 466 MiB of texture storage. A longer seven-angle measurement gave 9.5 to 11.1 ms per frame after warm-up. M02 Low fold-sized viewport, nine angles, 161.3 to 120.5 fps, 155 draws and 185 MiB. A longer M02 repeat over six views, retaining 606 samples per build after warm-up, measured 7.45 to 7.70 ms median and 13.1 to 13.2 ms at the 95th percentile. M11 Low over 12 holds and two shooters took 7.9 to 8.9 ms median. DGX1 Firefox M11 Low, nine angles, 71.4 to 83.3 fps, 373 calls, 1,633,241 triangles and 263 MiB. These are short desktop runs. The M02 slowdown needs monitoring on a handset. No new runtime images.

### A slung weapon through a fall • pass 65

A blast survivor borrows the death clip. On f7b07982 this hid the rifle for 132 ticks at 60 Hz. Keep track of a weapon already slung on the pack when the blast begins. As the soldier falls the sling pays out, the arm braces over the stock and the roll takes the weight. Preserve the hand-held and lethal cases.

| Equipment | Rejected fit | Current check |
| --- | --- | --- |
| Driver with field pack | The lower leather missed the carved stock by 8 mm. Giving the drum the same swing as the scope put the muzzle through the bracing hand. | Place the anchor within both cuts of the wood. Release the sideways correction once the drum clears the back of the roll. |
| Sniper | The sight bell nicked the roll during the uphill turn. On uneven ground the stock lifted into the sleeve. | Project both ends of the sight and the turret onto the pack axis. Roll the shoulder as the arm approaches the gun. |
| Fit and release | The original strap had a square section. The first replacement lost one attachment on the close model. | Rounded twin leathers with pressed edges. Check contact at both ends, unit normals, a second fatal hit, a mid-fall zoom and the original carry on return. |
| Zoom | On M11 frame 58 the detailed Thompson entered the ground by 6.5 mm between the pose update and draw. | Check both shapes once the second exists. Frames 58–60 after drawing each measure 8 mm above the sand. |
| Other loads | The Green Beret and Sapper have different kit. The scarred Driver has no field pack. | M03 Sapper and Green Beret are controls. The change covers the two weapons and field packs above. |

**Evidence.** On 29 combinations per weapon of stance, frame rate, terrain and detail, check triangles against the load and left arm. Eleven staged browser sequences on mission terrain with a slung weapon kept it visible for all 2,018 measured animation ticks. The smallest gaps in those sequences were 8 mm under a weapon and 5.4 mm under a leather. The separate artificial ruts leave as little as 1 mm under a strap. See `~/placement-audit-screenshots/{landing65*,native65*,range65*,firefox65*}` and `/workspace/graphics-proof/65-sling/` for 112 Chromium and 26 Firefox pairs. See the missed anchor in trial A and the rejected mid-draw change in trial J. The straps still pull taut as the torso rises, and the raised hands and elbow need more natural settling. Close-range hair and cloth remain open.

**Cost.** Median DGX1 Chromium M11 High over 30 views, 122 to 124 fps, 100 to 104 draws, 1.347 to 1.378 million triangles, 473 MiB of texture storage. M02 Low fold viewport over 13 views, 156 to 200 fps, 113 to 114 draws and 181 to 185 MiB. Firefox M11 Low measured 111 to 143 fps over 26 views, 264 to 266 MiB. No new image assets. M16 High fell from 89 to 70 fps across 13 short samples. I repeated nine angles with 909 readings per version. Median frame time went from 11.1 to 10.9 ms and p95 from 13.8 to 14.8 ms, 345 to 346 draws, 1,402,785 to 1,410,125 triangles and 451 to 455 MiB. These short desktop readings include a GPU readback. Both runs drained the texture queue first. The stay buffers grew from 1,344 to 18,720 bytes per rig that uses them. In two alternating Node runs the close Sniper pose took 0.29 to 0.43–0.47 ms median during this reaction. Check on a handset.

### Loading the same material twice • pass 66

A High run on the M11 Driver produced ten rejected uploads from the Three.js compressed path. The stack identifies the HD replacement but does not identify its file. To replay the timing on demand, draw each material separately after the mission loads. Finish the 512 px upload during the 1024 px decode, when the old code still expected an uncompressed image. Drawing the base has released all ten of its levels by that point.

| Check | c34a3505 | Required result |
| --- | --- | --- |
| M11 ochre plaster and vehicle paint, M02 boards and rusted sheet, limestone and cobbles after loading M15 and M21 | The forced late upload samples black. | Eleven populated levels, 1,398,128 BC7 bytes per texture. Match the ordinary upload pixel for pixel in each browser. |
| Register a sampler after base compression | The base already includes the vertical flip. The HD image comes out upside down. | Recover the original flip and alpha treatment from the shared source. Check sampler clones as well. |
| A refill arrives while another sampler still uses the small tier | Old levels can replace new ones and keep stale waiters alive. | Serve only the original source. A late initial image also leaves the HD copy intact. |

The controlled samples use real game textures, the GPU encoder and the renderer. The adjacent mission frames check normal play and carry separate timings. No material retouching, extra image tier or runtime shader. This does not certify every driver or prove the file behind the original M11 error.

### M11 support wrist • pass 67

The thumb web, wrist, rifle and sight have different constraints. At the original M11 camera, frame 285 in the 180 Hz sequence, the bent wrist looked broken even with the pads seated. Fit the heel once when loading the Sniper’s pressure pose, transform its normals and retain the existing contact patches. As the arm extends, share sleeve reach between shoulder and cuff. Release the free thumb before the wood crosses its palm.

| Captured fit | Bend between the measured wrist segments | Peak departure from the cuff-to-palm line | Visible reach |
|---|---:|---:|---:|
| 5520a4c1 | 26.8° | 10.1 mm | 35.14 mm |
| First | 6.4° | 2.6 mm | 34.76 mm |
| Second | 7.3° | 3.1 mm | 34.74 mm |

Keep the second fit. The small increase over the first in centre deviation preserves the heel's fullness and softens the shelf under the thumb. The line is a diagnostic for this view. It is not an anatomical limit. Cross-check with the existing Higgsfield [palm](materials/sources/palm55.json), [sleeve](materials/sources/prone-sleeve.json) and [foregrip](materials/sources/vertical-foregrip.json) studies. No new art or credits. Check the real [No. 4 and No. 32 sight](https://www.awm.gov.au/collection/C304234) when judging wood, cheekpiece and receiver scale.

- Only the Sniper uses this hand palette. Check the high and fold-size M02 burst, M11 transfer and M16 Driver control. View `/workspace/graphics-proof/67-wrist/evolution.jpg` for the original, both attempts and reference. See `/workspace/graphics-proof/67-wrist/index.html` for the wider shots and costs.
- The CPU check mirrors the hand deformation on the original and dense surfaces at 180, 60, 30 and 24 Hz. It found no contact faults among 544 sampled transfer poses. All ten intended pads stayed on the stock. The broader 360-sample interruption check found clean contact on the 157 pressure poses, with existing contacts before seating, including thumb, rifle and sleeve. Revisit the rushed upward swing, trigger hand, generic Marine and diver harpoons and pistol grips. The Driver uses a different solver.
- Movement, damage, detection, kit ownership and mission geometry stay unchanged. Grade all moving hands and their sleeves separately from the held pose.

### Valhalla crossings • pass 68

| Traversal | Evidence | Decision and limits |
|---|---|---|
| M21 north castle | The original guard crossed the wall and jumped 1.493 m sideways on the descent. Drawing the rail alone still left a boot in stone. | Stamp the raised wall at its own level. Keep the 29 cm course by the church. A uniform 42 cm obstructed the passage. The rear boot can still lift on the turn. |
| M21 plank and ladder | A new order midspan displaced e10 to ground level. The HQ wall probe missed the narrow course over the ledge. | Carry the current link to its end before replanning. Check both directions at HQ, the range and the inner wall. On L_hq1 the 13.5 m discontinuity was in the model origin. Measure the posed hips too. A hand still releases early above the wall. |
| M06, M09, M12, M21 and E05 | 390 crossings through, stopped, redirected, reversed or responding to a sound. Include a raised stair over an inaccessible lower floor and the last barracks riser. | No dropped link, jump or timeout in the scripted set. Across 31 maps, separately check authored and library ladder ends. This does not certify every possible crowd or incident. |
| M21 connectivity | 931 touched cells at 4, 7 and 10 m, 20 already blocked. All 34 directed links, six church checks and 7,381 previously connected pairs still route. | No changes to visibility, hull, ground or spawn layers. All 785 coordinate orders in the new replay clear the movement mask. |

Proof stays local at `/workspace/graphics-proof/68-ladder/index.html` and `/workspace/zoom-clips/shadow-six-m21-crossings-68.mp4`. The boot in the close view shows cloth through leather. Keep it visible in the controls for the next fit check.

### Footwear and stair support • pass 69

| Family | Matched test | Result and open detail |
|---|---|---|
| 116 pairs of boots | 232 toes at each of three mesh levels. Measure a centre notch at three heights with 27 rays across each cap. | Median of the worst notch per toe fell from 3.8 to 0.5 mm, 3.5 to 1.0 mm and 5.3 to 0.9 mm. Three, four and three toes respectively still exceed 3 mm. None exceed 5 mm. The heel, tip and lowest point keep the same millimetre bounds. Exclude the diver’s fins and the separate shoes of Grethe, her auxiliary and Tonino from this reshaping. |
| British web anklets | Green Beret and Sapper at M03, Sniper at M11, Driver at M16 and Green Beret in Paris. Reuse the [gaiter](materials/sources/field-gaiter.json) and compare a new [issue boot](materials/sources/ammo-boot.json). | Wrap the webbing around the shin, tuck the hem and place straps and buckles over the canvas. Derive grain, eyelets, seams, cap, mud, welt and sole irons in bind space. The laces are surface relief and the Sapper’s cuff still has a stiff lower fold. |
| Field, desert and riding boots | 74 field and 11 tropical bodies plus eight riding variants including the Spy. Compare straight, loaded, kneeling and folded knees. | The previous opening admitted cloth. In a rejected trial a raised thigh folded the top of the boot. Follow the calf on the riding shaft. Keep the tropical hem tucked through the deep flexion. A sharp reflection on the officer’s instep remains. |
| All 120 human rigs | The left shin twisted through a half turn on the way down and the boot rolled back in the other direction. M11 at 46% of the drop shows the failure clearly. | Swing the knee about the hinge, then ease flexion relative to the boot’s own bind pose. Keep the original swing clock and check the sole against the floor. 12,000 tracks outside that leg retain their timings and values. A very quick step remains visible at 24 Hz. |
| Valhalla M21 and E05 | The new shape changed the old step planner’s estimate of sole reach. Reproduce with a shot at (47.5, 36) and follow e67 down and back. | Transfer weight from one tread to the next by distance along the flight. Restrict this fit to narrow, solid, steep links and standing locomotion. Across 73,064 sampled approaches, holds, turns and traversals the nearest sole stayed within 6.6 mm. At the coarsest detail in a separate four-flight test the gap reached 15.5 mm. Strengthen sole shadows and check the stiff resting shin. |
| Street contact | Compiègne M16, Driver front view at (41.5, 136.2). | **Open.** The base and current builds both put the root at zero under a pavement raised by 35 mm. Test support on the finished paving, including the dropped kerb, before adjusting the visual height. |

Evidence stays local at `/workspace/graphics-proof/69-footwear/index.html`. Compare the toe, inside rim, fallen knee, raised ankle, shoulder and overhead controls. The camera and animation time match. The resulting joint pose changes with the boot fit. These held views use the live environment with an actor posed on a fixed mark. For movement see the live stair investigation.


### Paris streets and shop windows • pass 70

| Family | Measured change | Remaining work |
|---|---|---|
| M15 Paris Burning, main streets and skyline | Fit each opening to a single room. Replace the blue wash with reveals, louvred shutters, curtain depth and glass with a street reflection. Use cut limestone, pale trim, oak, painted iron and coursed slate. | The reflection follows the camera but does not contain live traffic. Check the blank double door in the shoulder view, the mortar line through a projecting stone and the blue-grey dormer. |
| Ground floors | Match six businesses to their displays and door views. Set 446 boards in three widths per trade, tuck 1,267 fixed or rolled awnings under the cornices, give 529 cases sills and fit pulls to 445 oak doors. Retain the existing handle at the Marais butcher. | Heavy corner views still exceed 33 ms on the development machine. At the closest range the brass backplate needs screws and the cut of the handle still shows. |
| Balcony returns and kiosks | 942 continuous balcony runs. Check 4,023 feet, 1,636 side returns and 2,099 corbels against the stone. Fit the newspaper counter to 16 kiosks. | Fine ironwork still compresses edge on. The three papers repeat around a kiosk. |
| Street fittings | Count 330 block lamps, 154 boulevard, 78 square, 8 Étoile, 2 HQ, 16 quay, 32 bridgehead, 24 double bridge and 8 Concorde standards. | 652 poles and 676 lanterns. Review milk glass, caps, three close pairs, curb joint direction, drains and the kerb to walk gap. |
| Other 30 maps | Inventory 207 library placements, 107 opaque glazing slots and 522 standard kit windows on 24 hosts. No changes to these maps in this pass. | Start with E07 lodge and farm, M12 service walls, M03 timber, M21 castle and E02 Naples. M03, M11 and E07 keep their previous appearance as comparison views. |

Rebuild with Python, NumPy, Pillow, SciPy, the DejaVu family and the bundled Anton. Run `paris_glass.py`, `ashlar.py`, `roof_slate.py`, `enseignes.py`, then `paris_joinery.py` in [materials](materials/). Use the original-size sources and the adjacent prompt and digest records. The six new studies cost zero credits. All 18 runtime maps together occupy 1,920,408 bytes on disk. Controls, rejected iterations and original frames stay local in `/workspace/graphics-proof/70-paris/`.

### Paris footways and contact • pass 71

| Family | Measured change | Remaining work |
|---|---|---|
| M15 shops and streets | 500 runs in three districts. Align the grain and slab courses with the frontage. Use 427 texels/m on the walk and about 512 texels/m on the curb. Mastic, cut flags, capillary darkening along the joints and pools by the curb share the measured edge. | The shallow film reflects the street study and sky. Live passing traffic is absent. In deep doorway returns, the inner bed uses the district grid. |
| Drainage and corners | Replace the two solid plates at each of 700 grilles. Set all 5,600 slots over recesses. Grade the four raised seats round the café. Trim Friedland and Rivoli at four real corners, including the 12 mm bevels. | The black slot interiors still lose separation at grazing angles. Check the other 190 avenue drains, 94 street covers and the bases of the 652 lamp standards separately. |
| Boots and tyres | Sample the visual surface by position. For a two-legged rig on the pavement use the sole in joint space. The new contact test checks four LOD visits with a boot on each level. | Crossing frame 45 still measures 9.6 mm into the stone. Inspect the swing after pivoting, prone limbs, casualties, crowds and lamp bases in further passes. |
| Rest of the 31-map inventory | M15 alone uses the Paris district meshes. E03 ring curbs and M21 flagged terraces have their own builders. Keep the M03, E07 and M11 control views. | The [detail filter](renderer-checklist.md#ground-and-facade-detail-at-changing-zoom) is ready for separate flight tests on rock, snow and concrete. Do not project it in static world coordinates on moving subjects. |

Rebuild the six WebP maps with `python3 docs/materials/footway.py` and `python3 docs/materials/curb.py`. The two included Higgsfield sources `pave71` and `tar71` belong to the project library with their prompts, dates and SHA-256 records. They occupy 4,138,998 bytes outside the web build. The albedo, normal and half-size packed maps total 666,794 bytes. Local captures in `/workspace/graphics-proof/71-surfaces/` include the rejected joins and motion tests.

### Field equipment and the last zoom • pass 72

[Starting equipment by map and actor](materials/field-equipment.tsv) comes from the 31 map definitions, including both practice maps. The unit survey in `tests/unit/eye-gear.test.mjs` uses each actor's inventory and the ability registry after admission to play. Of 140 placements, 127 start in the field, eight begin in captivity, two in hiding and three join later. A placement can have several abilities. Of 1,271 actor and action pairs, 496 require an item and 333 have a fitted eye prop. This inventory excludes pickups and optional rules. It does not assert that a matching screenshot exists for every row.

| Equipment | Coverage and evidence | Still open |
|---|---|---|
| No. 4 and Lee-Enfield | Keep the Sniper's existing magnifier and compressed rifle. Five expansion maps issue an iron-sight rifle. The E08 backsight has a clear aperture above the foresight. | The revised trigger wrist turns 36.6° instead of 77.8°. Improve the joint relief and the compression at the cuff. |
| Thompson and harpoon | The Driver starts with a Thompson on eight maps. The Marine has a harpoon on 19. Test the rear sight, trigger and both bridge supports on the packed mesh. | The rear box and harpoon cap lack depth from directly behind. Check both support hands and sliding parts in motion. |
| Sidearms | M11 and M16 start the Driver with a Colt. Sapper and Spy carry the Walther. Grethe has a Beretta. The Green Beret wears rolled sleeves. | From the rear, the hand leaves too much of the backstrap exposed. Give each slide and grip a distinct profile. Check the bare forearm in direct light. |
| Close tools | Knife, syringe, cutters, stone, packet, grenade and two charge types. Use the drawn glass and both assembled canvas loads for intersection checks. The timer and remote unit share a hand fit. | The hand moves with the tool. Finger articulation and weight transfer still need work. The shovel, aid kit and secondary commands retain their field animations. |
| View and movement | Follow the stance and distance travelled. Check the arm and body in three levels of detail, shadows, reverse zoom, camera near plane, height, interrupted turns and picking. | Test more slopes, actual phone hardware and extended prone actions. Verify the kit in deep shade and under moving lights. |

Regenerate a grip with `node tools/art/bake-sight-hands.mjs --grip colt1911`. Substitute the name after `eye-` for another assembly. Omit the grip to bake the scoped rifle. Add `--check` for a byte comparison. The 13 new files total 1,585,164 bytes. They load individually on demand. The scoped rifle file is 257,628 bytes. Reference images [field of view](materials/sources/out-look72.json) and [handgun](materials/sources/handgun-eye72.json) are generated Higgsfield studies and stay outside the web build.

### First-person grips, No. 32 and Sapper • pass 77

[Inventory in all 31 maps](materials/field-equipment.tsv) covers 140 placements. The 15 items use 14 packed grips. The timer and the radio share the canvas grasp. Recheck a change against the packed triangles as well as the finished image. Run `node tools/art/bake-sight-hands.mjs` to refresh the common rifle and use the named grips above for the other weapons.

| Review | Coverage and revision | Remaining work |
|---|---|---|
| Rifle and scope | 21 maps with the Sniper. Moving eye, wider live glass, light at the rim, fine wires and a tapered post. Shoulder 2× and first person 2.32× are framing choices. [Optical reference](https://www.gunsinternational.com/articles/collecting/antique-firearms/searching-for-the-best-world-war-ii-sniper-rifle-part-2.cfm?art_id=127). | Check the collar and target halo in snow, then the skyline behind the M15 long shot. Keep scoring the glass separately from the target. |
| Hands and field weapons | Renewed contacts and cuff fit. Check the blade, syringe, pistol grips, long arms, stone, cutters and packet in the idle and raised poses. | The Spy’s cuff still looks roomy. The thumb needs finer creasing and the forearms look cylindrical at some angles. |
| Timer, radio and grenade | Timer in 5 maps, radio in 10 and grenade in 12. Redesigned the wrapped load, stitching, straps and fittings. Rounded the grenade and made the lever follow its shell. | The lower canvas seam is still firm. Inspect both hands through the full planting motion and in crawl. |
| Stability | Same view in the snow, desert, city and at night. Keep the reticle tied to the real ray at both margins. Verify the warning stays legible against lit snow and dark rafters. | Real fold thermals, moving highlights on the bluing and sustained pans in crowds remain open. |

Local gallery `/workspace/graphics-proof/77-arms/index.html`. Rejected I put a white kink in the canvas in snow. J keeps a softer join. G lost too much forearm texture in shadow. H recovers the grain. These changes are still below photographic quality.

### Sapper placement and recovery • pass 80

| Subject | Finding in the game | Status and next check |
| --- | --- | --- |
| M02 timer | The old load stayed in front of the player as another appeared on the ground. Follow one parcel onto the snow and lift it again. Keep the dial facing the same end until stowed. | Improved. On the return the timer still dips low for two frames. Inspect the nearest thumb and the dark shadow in low sun. |
| E04 radio | The early draw crossed the soil. The new carry tucks the elbows and routes the aerial to the right. Inspect the contact from prone and the fingers opening in sequence. | Improved in the level view. A steep downward look can still bring the hands too low. Check the entire pitch range and the sleeve at the near edge. |
| M11 radio and Mills | Repainting the ground prop accumulated tilt on an incline. The ground prop now starts level on each repaint. The visible load follows the actual release. | Improved. The opening still looks deliberate and the forearms are foreshortened. Verify against steeper berms. The grenade needs its own throw. |
| Field actions | Paired frames from tactical start through shoulder and eye level, including the unchanged starting views, at `/workspace/graphics-proof/80-placement/index.html`. Rejected trials remain in `trials/`. | This covers planting and recovering charges. Next check injection, knife contact, wire cutting, throwing and other time-based interactions against their actual event frames. |

### Sapper at the limits of the eye camera • pass 80, follow-up

| Setting | What changed | Verdict and next check |
| --- | --- | --- |
| M02 standing, timer | The dial dropped out of the view on pickup. The wrists now keep a firm hold as the eye rises. | Improved at frames 165–171. The snow shows an isolated dark oval when looking down past the hands. Check which contact mark belongs to the hidden boot. |
| E04 prone, radio | At 81° down the ground hid the case. The first correction sent the hands past the top edge. Follow a ground-parallel arc to the side instead. | Improved at frames 89–95 and 166–178. The last thumbnail and the canvas corner still fill the upper right. The grass underneath needs depth. |
| M11 standing, radio | Compare the load against the desert horizon, its contact with the incline and the transition from the grenade. | Check wrist weight and the aerial during a turn. The grenade still needs a separate release animation. |
| M02 and E04 pacing | Keep already fitted neighbours through a brief bend. Pay for a newly fitted portrait only at close range. Begin linking the equipped charge during the move to the Sapper's eye. | Fewer long M02 frames. Compare first use and repeats on the same GPU. Fold dimensions on DGX do not measure a phone's thermal limits. |

Matched originals in `/workspace/graphics-proof/80-recovery/`. Keep N, rejected P and the later steep trials accessible. Release the case on the original task clock even when a frame is late.

### The last step and interrupted recovery • pass 90B

The M13 fall looked clear until the grounded pose replaced the recovery clip. It pushed the trailing boot 55.6 mm into the western spring. The same contact occurred on the grass in M00. Use a 2 mm grid of the closed iron with heights rounded up to millimetres. Measure both shins and boots in that frame and pivot the leg about the hip. Preserve the ankle roll and knee angle. The shared 149,760-byte grid updates in batches during recoil. A settled boot reuses its measured pose. Removing the support brings it back to the original floor over 160 ms.

| Site | Evidence at 60 Hz | Decision |
| --- | --- | --- |
| M13 quay | Frames 159–235, 1.8 mm above the eye at rest and 19.7 mm from the jaws | Reject a point-only test and the fit that rescaled the incoming hip rotation. The coarsest boot has an 8.4 mm gap at this pose. |
| M00 grass | Frames 156–232, 3.3 mm above the eye and 20 mm from the jaws | Keep the corrected contact. The rigid shoe can still appear to balance on a single point. |
| M03 snow | Frames 99–175, sole 2.3 mm above ground and 35.5 mm clear of iron | Leave the foot on the ground. Press the snow against the moving bar until the palm releases it. |
| M00 early hand order | Fixed exercise, guard starts east of the Sapper. Plant 59, trip 96, inventory back 114 | The old ankle moved 178 pixels in a frame. Motion alone cut this to 14 pixels but both jaws met the boot. Keep the iron in place until the boot lifts. |
| M03 first person | Frames 54–65, both pressure and release, 140 draws throughout | Reject a thumb that rolls out of sight and a stiff hand that lifts all four pads together. A smaller outward rotation preserves the pad. It still looks too short from above. |
| E04 behind the Sapper | A separate prone trial at 0.67 m shortened the wrist bend but skated across the ground | Keep the turn out of this release. Revisit foot placement, late cancellations and sleeve clearance together. |

The first three checks compare the posed calf and boot triangles against the solid parts, including individual chain links. All 1,386 checks cleared across three detail levels. The M13 end-on camera loses the view behind the Sapper from frame 227. Use the side view through 235. In M00 the interrupted order is a controlled movement fixture on the real map, with the patrol moved to the approach and a walk order replacing its AI. It exercises the actual plant, trigger, damage, retrieval and fall. The Sapper’s helmet still comes close to the toe. The trap disappears abruptly at the end of the external stow. A clean leg test does not certify the whole cast.

The [earlier study](materials/sources/field-spring83.json) still supplies the reference. We checked the fingertip adjustment against the independent CPU evaluation on 10,398 vertices and 21 pose samples in each browser. Largest position discrepancy 0.00161 mm, largest normal discrepancy under 0.000001. No new PBR maps. The source frames, rejected variants, timing tests and clips stay local.

**The second camera.** The side view passed with the trap on the ground, but the first-person model rose through the boot. We repeated the interrupted pickup in M00 from the front and almost directly behind. The same exercise starts the grip at frame 114 in each run.

| First-person test | Result | Decision |
| --- | --- | --- |
| Original, then Glow | Boot against steel in 23 of 36 frames, then 15 of 36 | Matching the closing angle alone leaves the held copy too far forward. |
| Birch, then Willow | Birch hides one hand. In Willow the camera follows the pull. Iron clears for 64 frames. | Keep both hands visible. Test the sleeves separately. |
| Larch | Two wrist contacts at 128–129 in front and 15 near the trailing leg at 114–128 in reverse | The pulled-back grip alone leaves too little room for the wrist. A quicker draw also fails. |
| Raven | Another 82 mm of toe lift at the apex, with the leading elbow drawn in during a reverse pickup | The contacts clear but the forearm bends like hose. |
| Knot | Reduce the elbow turn and taper it to zero at the cuff. Keep the same palm, spring and camera path. | Both legs clear the steel and wrists in 64 forward and 65 reverse samples. The thumb is blunt and the fingers still curl quickly at 128–132. |

The front view now reveals the fingers at frame 125. In reverse the boot still briefly obscures them at 120. Compare matched starts and simulation ticks. The camera moves with the hands partway through retrieval. Intersection checks on the posed triangles add substantial CPU time, so these diagnostic frames cannot establish gameplay speed. The forward recheck used the same reach as Raven. The extra sleeve adjustment applies on the reverse approach.

**Council.** Scores follow the [14 criteria in order](../AGENTS.md#overnight-hyperrealism-council-loop). A dash indicates missing evidence. These ratings cover the controlled trials. HELD is the shared jaw trial and Elm adjusts the thumb. The first-person M00 exercise is separate from the external camera.

| View and variant | Graphics | Movement | Direction |
| --- | --- | --- | --- |
| M00 original pickup | 5/6/6/6/5/—/3/3/—/4/7/6/7/4 | 3.5/5/4.5/5/4.5/4/2/2/—/3/6/5/5.5/3.5 | 5/6/5/6/5/—/3/3/—/4/5/5/7/4 |
| M00 motion only, rejected | 5/6/6/6/5/—/5/4/—/5/7/6/7/5 | 4/5/4.5/5/4.5/4/4.5/3/—/4/6/5/5.5/4 | 5/6/5/6/5/—/4/3/—/4/5/5/7/4 |
| M00 HELD | 6/7/6/6/5/—/6/6/—/6/7/6/7/6 | 4.5/5.5/4.5/5/4.5/4/6/6/—/5.5/6/5/5.5/5.5 | 5/6/5/6/5/—/6/6/—/6/7/6/7/6 |
| M03 original hand | 5/6/6/6/5/—/4/4/—/5/7/6/7/5 | 4/5/4.5/5.5/4.5/3.5/4/3.5/—/4/—/5.5/—/4.5 | 5/6/5/6/5/4/5/5/—/5/7/6/5/5 |
| M03 bent fingers, unchanged thumb | 6/7/6/6/5/—/6/6/—/6/7/6/7/6 | 4.5/5.5/4.5/5.5/4.5/5/5/5/—/5/—/5.5/—/5 | 5/6/5/6/5/5/6/5/6/6/7/6/6/6 |
| M03 thumb tucked too far | 5/6/6/6/5/—/5/5/—/5/7/6/7/5 | 4/5/4.5/5.5/4.5/5/5/4.5/—/4.5/—/5.5/—/4.5 | 5/6/5/6/5/5/6/5/6/6/7/6/6/6 |
| M03 shorter tip | 6/7/6/6/5/—/7/6/—/6/7/6/7/6 | 4.5/5.5/4.5/5.5/4.5/5/5.5/5.5/—/5.5/—/5.5/—/5.5 | 5/6/5/6/5/5/6/5/6/6/7/6/6/6 |
| M00 first person original | 5/6/6/6/5/—/3/3/—/4/7/6/6/4 | 3.5/5/4.5/5/3.5/4/2/2/—/3/5.5/5/—/3.5 | 5/6/5/6/4/4/3/3/—/4/5/5/5/4 |
| M00 Glow | 6/7/6/6/5/—/6/5/—/6/7/6/7/6 | 4/5.5/4.5/5/3.5/4/5/3.5/—/4.5/6/5/—/4.5 | 5/6/5/6/4/4/5/4/—/5/6/6/5/5 |
| M00 Birch | 5/5/6/6/5/—/5/6/—/4/5/5/7/4 | 4/5/4.5/5/3.5/4/5/6/—/5/5.5/5/—/5 | 5/6/5/6/4/4/5/6/—/5/5/5/6/5 |
| M00 Willow | 6/7/6/6/5/—/7/7/—/7/7/7/7/7 | 4.5/5.5/4.5/5/3.5/4/6.5/6/—/5.5/6.5/5.5/—/6 | 5/6/5/6/4/4/7/6/—/6/7/6/6/6 |
| M00 reverse Larch | 5/6/6/6/5/—/4/4/—/5/7/6/5/5 | 4/5/4.5/5/3.5/4/5/3.5/—/4.5/6/5/—/4.5 | 5/6/5/6/4/4/5/4/—/5/6/5/—/5 |
| M00 reverse Raven | 5/6/6/6/5/—/5/6/—/5/7/6/5/5 | 4/5/4.5/5/3.5/4/5/5.5/—/5/6/5/—/5 | 4/5/5/6/4/4/4/6/—/4/6/4/—/4 |
| M00 reverse Knot | 6/7/6/6/5/—/7/7/—/7/7/7/5/7 | 4.5/5.5/4.5/5/3.5/4/6/6/—/5.5/6.5/5.5/—/5.5 | 5/6/5/6/4/4/6/6/—/6/7/6/—/6 |
| M00 forward Raven | 6/7/6/6/5/—/7/7/—/7/7/7/5/7 | 4.5/5.5/4.5/5/3.5/4/6.5/6.5/—/6/6.5/5.5/—/6 | 5/6/5/6/4/4/7/7/—/6/7/6/—/6 |
| M03 Elm | 6/7/6/6/5/—/6/6/—/6/7/6/7/6 | — | 5/6/5/6/5/5/6/6/—/6/7/6/6/6 |
| M13 and M00 fallen boot before | — | 4/5/4/5/4.5/4/4/2.5/—/4/—/5/—/4 | 5/6/5/6/5/—/5/4/—/5/7/6/7/5 |
| M13 and M00 spring support | — | 4.5/5.5/4/5/4.5/4/6/6.5/—/5.5/—/5/—/5.5 | 5/6/5/6/5/—/6/6/—/6/7/6/6/6 |
| Add heel shadow | — | 4.5/5.5/4.5/5/4.5/4/6/6.5/—/5.5/—/5/—/5.5 | — |

### Sapper, guard and field spring • pass 90

20 starting loadouts include a trap. M00, M02–04, M06–07, M09–11, M13–14, M19–21, B00, E01, E03–04 and E06 start with one. E08 starts with two. M01, M05, M08, M12, M15–18, E02, E05 and E07 have none at spawn. The same animation handles a recovered trap.

| Review | Matched evidence and decision |
| --- | --- |
| 1. Shape | Compare the [Higgsfield field study](materials/sources/field-spring83.json) with the M13 dock. Keep the worn outside rim, recessed pan and spring tongue. Retain the 0.5 m trip radius. |
| 2. Mechanism | Follow the M02 pick-up, wind-up, reset and second trigger. One transfer owns the held and planted models. Suppress the duplicate body prop in the eye pass. |
| 3. Steel | M13 frame 39 exposed blocky teeth. Round the roots and taper the working faces. Repeated bright tips on the far side still betray the pattern. |
| 4. Mapping | Project the existing fibre channels in the iron’s own coordinates before animation. The pan, lip and bearing wear now follow their parts. No new atlas. A full checker-density survey remains open. |
| 5. Finish | Let rust lower metalness and raise roughness. Retire file scratches between 0.65 and 3.6 mm per pixel. Compare M13 stone and M03 winter light as the jaw lifts. |
| 6. Moving contact | At the same tick on M03 the old spring fired beside the heel. An early fix reached the pan but stopped the band short. Use the fitted boot to limit the angle until the heel rises. See `press-end.jpg`. |
| 7. Playback cost | At 1280 × 720 Low in Firefox the M03 placement median and p95 were 14 and 19 ms before, 13 and 15 ms in the last pressure take. For the trip sequence they were 21 and 28 ms before, 18 and 22 ms after. All 290 times matched. Estimated texture allocation went from 242.2 to 246.2 MiB. |
| 8. Listen and inspect | The step depresses the pan, then the end stop rings. The cues were 267 ms apart on snow and 250 ms on stone. In isolation the snow compresses with less metal decay. Check the full mix and small speakers separately. |

**Contact limits.** The opening trial checked 24 samples in each of the 20 equipped loadouts. These were chosen placements. The final enemy probe checked both lower legs against rigid steel on 99 enemy variants at 30, 60 and 120 Hz and with uneven frame times. One earlier build crossed twice during a turn on a slope. The revised fit had zero crossings in 69,310 sampled poses across 6,084 runs. This does not cover the time between samples or the loose chain after it settles. Game events and damage remain on the original simulation tick.

**Still open.** At E04 the loaded wrist no longer collapses as the spring passes beneath the shoulder. In a separate prone test at 0.67 m, the left sleeve still meets the return spring during extreme reverse reaches. Across 26 placements and 26 ticks per placement there were 17 affected ticks. Two also caught a fingertip on the eye. Check the elbow path and the broad, flat release fingers again. The heel now appears to take a glancing injury before the jaws close. Check the raised trailing shin on M03, the distant crawling Sapper on M13 and the early 138 ms frame when the guard approaches. Fold here denotes an 884 × 734 viewport on DGX1.

**Independent council.** Scores out of ten follow the [council order](../AGENTS.md#overnight-hyperrealism-council-loop). Each cell lists realism, fidelity, lighting, materials, environment, effects, animation, physics, sound, immersion, gameplay, art direction, performance and impact. A dash means untested. These are judgments of the sampled sequences only.

| Trial | Graphics | Movement | Direction |
| --- | --- | --- | --- |
| Control | 4/5/5/4/5/3/2/2/—/3/5/5/6/4 | 3.5/4.5/4.5/4.5/4.5/3.5/2/1.5/—/2.5/4/5/5/3 | 4/5/5/5/5/3/2/2/4/3/4/5/6/3 |
| L • pick up and place | — | 4/5/4.5/5/4.5/4/4.5/3.5/—/4.5/6/5.5/5/4.5 | 5/6/5/5/5/3/6/5/—/5/6/6/5/5 |
| R • move on the ground | 5/6/5/6/5/5/5/5/—/5/6/6/6/5 | 4/5/4.5/5/4.5/4/5/4.5/—/5/6/5.5/5/5 | 5/6/5/6/5/3/6/5/—/5/6/6/5/5 |
| T • spring and debris | 5/6/5/6/5/5/5/5/—/5/6/6/6/5 | 4.5/5/5/5/4.5/4.5/5/5/—/5/6/5.5/5/5 | 5/6/5/6/5/5/6/6/—/6/6/6/6/6 |
| W • touch the paving | — | 4.5/5.5/5/5.5/4.5/4.5/6.5/5.5/—/5.5/6.5/5.5/5/5.5 | 5/6/5/6/5/5/6/6/6/6/6/6/6/6 |
| Y • grip | 5/6/5/6/5/5/6/5/6/6/6/6/6/6 | 5/6/5/6/5/4.5/6/5/5.5/5.5/6.5/6/5.5/5.5 | 5/6/5/6/5/5/6/6/6/6/6/6/6/6 |
| Z • snow | 5/6/5/6/5/5/6/5/6/6/6/6/6/6 | 5/5.5/5/5.5/4.5/4.5/6.5/5.5/—/6/6.5/6/5/6 | 5/6/5/6/5/5/6/6/6/6/6/6/6/6 |
| ZA • first draw | 5/6/5/6/5/5/6/5/6/6/6/6/6/6 | 5/5.5/5/5.5/4.5/4.5/6.5/5.5/5.5/6/6.5/6/4.5/6 | 5/6/5/6/5/5/6/6/6/6/6/6/5/6 |
| Pressure, wrist and snow | 5/6/5/6/5/5/6/5/6/6/6/6/6/6 | 5/6/5/5.5/4.5/4.5/7/6.5/5.5/6.5/7/6/5/6.5 | 5/6/5/6/5/5/7/6/6/6/6/6/6/6 |

The graphics reviewer heard the earlier dry cues. The director also heard the revised snow mix. The M03 Firefox first placement frame took 186 ms in ZA. Preparing the shared prop before it was needed brought that frame back to 11 ms, against 14 ms on the control. Measurements include a one-pixel readback, so these times differ from real-time display intervals.


### Cliff seams and recorded solutions • pass 89

| Area | Evidence | Remaining test |
| --- | --- | --- |
| M11 • oil crater | Firefox and Chromium disagreed on 83 standing cells beneath the pool. The same recorded orders now run on Firefox at all 24 checkpoint ticks. | Verify scheduling under real frame pressure separately from the 30 Hz controller trace. |
| M05 • summit and M08 • plateau | Changing the inset alone left two unstable caps at the map boundary. Both recordings now finish on Firefox. | Keep testing at the map apron when redressing cliff edges. |
| Campaign • 17 maps with authored cliffs | The alternate length calculation changed 7,915 index entries on the original meshes, 1,277 on the first trial and zero on the final version. V8 kept all 160,342 vertices and 849,258 indices. | No new artistic grade. Snow, plateau and desert close-ups still need separate reviews. |

### Spy and guard • pass 87

18 of 31 loadouts include the Spy and a syringe. M03, M05, M07, M09, M11, M12, M15, M16, M17, M18, M21, B00, E02, E03 and E05–08 use the same contact animation. The other maps have no Spy at spawn. In the staged approaches only the Spy moves to the test mark, 0.94 m from a live guard on walkable ground. Matched inputs include zoom and facing. The rear camera follows the new contact. Oblique turns change both visual roots during frames 87–133 as the characters pivot around their feet. The separate M11 solution test starts at spawn and allows the game's live fallback if the recorded starting state differs.

| Inspection | Result | Open work |
| --- | --- | --- |
| M11 • front and rear | The first-person needle ended 7.2 mm from the skin at frame 111 in front. Now the visible end sits on the neck in both Chromium and Firefox. In third person, 12 mm of steel disappears into the model. | The thumb hides part of the scale. The inside wrist fold is still deep in profile. A head refit can stall the first frame when the disguise comes off. |
| Dark collar • E08 | From behind at 44°, the barrel previously pointed into space beside the rifle sling. The guard turns as the Spy steadies him. Both actors keep their feet. | The forearm can still obscure a small area of the guard's sleeve. Rifle clearance at the outer edge of the frame is tight. |
| E07 headphones and M03 winter coat | Track the exposed skin above the fitted collar. Skin, pressure and withdrawal share a point as the head moves. | Check slopes and intervening scenery separately from the flat approach tests. |
| Spy and Farmhand • flat cap | Conform the crown above the band. The previous low spot exposed hair when the two heads separated. Check the real meshes and keep the same width, peak and height. | The felt still lacks fine fibres. Check the Farmhand during crouched movement. |
| Uniform under the M11 shoulder tab | Fixed 30 lining folds in 16 of the 18 tropical and engineer variants checked. Intersections across 594 posed frames fell from 133 to zero. No hard black bow shape remains below the tab through frames 119–125. | A softer square stain is still visible. Kept the wider winter collar out of the fix because applying the same fold introduced a crossing on one of those collars. |

The grip uses one offline fit at rest and one at contact. The browser blends the same hand between them. All 61 sampled positions passed the tool and self-intersection checks. Applying pressure to the entire cuff cleared one shirt but made the sleeve double back on a second guard. Moving just the outside of the fold kept the same grip. The thumb stayed within 0.38–1.01 mm of the plunger in the pressure sweep. In a level-ground sweep of 99 guards at 24, 30 and 60 Hz, the maximum distance to skin during the press was 0.111 mm. The sweep covers three approaches at one starting distance. A separate depth check compared 10,082 samples of nearby body geometry to the eye layer. Of 63 overlaps, 55 projected outside the frame and eight behind the foreground hand. These stay open for follow-up. See `/workspace/graphics-proof/87-needle/` for the old, rejected and revised shots.

### Seine crossings • pass 88

M15 Paris Burning contains the eight Paris crossings in this build. The railway and rural bridge kits use separate models. The linked AFGC histories and the [City of Paris stonework photographs](https://www.paris.fr/pages/restaure-le-pont-neuf-va-bientot-retrouver-son-eclat-d-antan-17434) guided the silhouettes and details. These are wartime interpretations scaled to the mission’s compressed river width. Neither arch counts nor gradients are survey data.

| Crossing | Centre above datum (m) | Peak grade (%) | Detail to inspect |
| --- | ---: | ---: | --- |
| [Pont d’Iéna](https://www.afgc.asso.fr/history-heritage/pont-diena-a-paris/) | 3.86 → 0.679 | 120.6 → 6.1 | Stone coping beside the Eiffel Tower |
| [Pont de l’Alma](https://www.afgc.asso.fr/history-heritage/pont-de-lalma-a-paris/) | 3.86 → 0.723 | 120.6 → 6.0 | Stone arches and cutwaters |
| [Pont Alexandre III](https://www.afgc.asso.fr/history-heritage/pont-alexandre-iii-a-paris/) | 3.86 → 0.688 | 120.6 → 6.0 | Low metal arch with open ribs |
| [Pont de la Concorde](https://www.afgc.asso.fr/history-heritage/pont-de-la-concorde-a-paris/) | 3.86 → 0.698 | 120.6 → 6.0 | Turned stone balusters |
| [Pont Royal](https://www.afgc.asso.fr/history-heritage/pont-royal-a-paris/) | 3.86 → 0.674 | 120.6 → 6.1 | Stone coping and the objective wiring |
| [Pont Neuf](https://www.afgc.asso.fr/history-heritage/pont-neuf-a-paris/) | 3.86 → 0.740 | 120.5 → 5.4 | Bastions projecting over the piers |
| [Pont au Change](https://www.afgc.asso.fr/history-heritage/pont-au-change-a-paris/) | 2.80 → 0.585 | 131.2 → 6.8 | Relocated lamp at the narrow landing |
| [Pont au Double](https://www.afgc.asso.fr/history-heritage/pont-au-double-a-paris/) | 3.86 → 0.585 | 120.6 → 6.5 | Open iron arch and rail |

Each profile uses 201 evenly spaced samples of the walking surface, from bank to bank. Compare all six cameras per crossing in `/workspace/graphics-proof/88-seine/matched/`, with the camera records in `matched.csv` and heights in `grade.csv`. The tactical pairs include the surrounding streets. Keep the intermediate attempts separate. The first stone arches fouled the boat, the first footway let water spray through the stones and a lip stood proud on the Pont Neuf bastions.

**Candidate.** All 16 foot crossings and the escape launch cleared. At Low the water gives too little reflection near the piers, passengers disappear aboard the launch and the selection ring can draw over stone. Some distant overhead views lose the street behind Notre-Dame, the clock tower or the Eiffel Tower. Revisit those views, the civilian gait and on-device frame times before approving the scene.

### Interrupted throw • pass 86b

Compare E06 frame 108 in `/workspace/graphics-proof/86-turn/release.jpg` with the previous release at the same camera. The Driver no longer turns into a momentary opening. On the second row the Diver opens his ring and little fingers farther. Keep `arrest.jpg` as a rejected capture. Its first-person frames came from the old hand script. The grip still reads tight and the gun slides under a splayed hand. Next check contact in the Spy’s two-handed brace, across summer and winter uniforms.

### Throws in the world • pass 86

Use [the opening hand](materials/sources/cast-open85.json), [wool at the elbow](materials/sources/prone-sleeve.json) and [the Thompson grip](materials/sources/vertical-foregrip.json) together. The command and item counts below are unchanged. All 12 playable rigs including disguises enter the test, in both stances. Grethe and her auxiliary uniform use the paper packet. Only the Sapper has the grenade.

| Angle | What to follow | Remaining weakness |
| --- | --- | --- |
| M11 shoulder, profile and tactical | Pivot over the boot, elbow clear at 107–108, single grenade leaving the palm at 115. Switch into and out of first person mid-throw. | The hand gathers the grenade without a full belt reach. The cliff can obscure a free orbit. |
| E02, Tonino beside the wall | The paper packet clears his fingers at 97 without changing to a grenade. Check that the rear foot stays down. | Diffuse cyan shadow, small paper edge in flight. |
| E06 steps, Driver prone | Fingers and Thompson clear the granite. The barrel rests under his palm. Check both angles during pickup and interruption. | The hand crosses the face from one angle. The two weapon meshes differ in resting height. Check the free hand after the crawl resumes and on steeper stairs. |

Local `/workspace/graphics-proof/86-brace/` keeps the rejected holds, the two attempts at zoom, the low camera and the wider framing. See `e06-knuckles.jpg` at native pixels for the incorrect palm and the stair corner. The projection checks use the open shoulder boom. Physical obstacles, arbitrary edits and a real folding phone remain separate tests.

### Throw and recovery in first person • pass 85

The [motion plate](materials/sources/cast-open85.json) suggests releasing the thumb first and relaxing the outer joints as the palm turns down. Check the nail highlights against the rail. Keep the full-width shots as well as the crops. Count starting equipment as in pass 81.

| Throw | Authored inventory | Matched proof and open work |
| --- | --- | --- |
| Sapper, grenade | 12 seats on 12 maps | M11, frames 107–108 for the reported sleeve cut, 115 for first flight. Pass 84 had cleared the cut at that angle. Now the right arm follows through from the right shoulder. At 884 × 734 the grenade stays inside the wind-up. Check the hollow web at the thumb and nearly parallel fingers in the drop. |
| Stone | 41 seats on nine maps | E06, Diver crawling. The hand opens and the wrist rolls. The hand hides the stone at 97 and the dark wall still competes at 98. Check the Driver from the ground when addressing long guns. |
| Paper packet | 12 seats on nine maps | E02, Tonino prone and upright. E04, Sapper at the wire. The thumb clears before the last two fingers. The packet is edge-on very briefly and still feels light. Check the nail flashes. |

Local `/workspace/graphics-proof/85-throw/` keeps the original M11 cut, the rejected hook and the E02 full-sway stress case beside the ordinary releases. The first-person checks cover timing, collisions with the prop and the sleeve. Third-person turns, transitions to the floor, held rifles and recovery while moving need separate proof.

### Paved ground • pass 84

The registration check covers all 31 maps. Twenty-three have hard meshes. M02, M04–07, E04, E07 and the B00 benchmark keep the underlying ground. On a synthetic rolling surface over the authored footprints, all 1,840 independent ray comparisons agreed. The real campaign captures below are separate from that geometry test.

| Field case | What changed | Status and next inspection |
| --- | --- | --- |
| M13 Le Havre | Bare spring, pan and chain stay on the stone through setting. The held parcel and remote charge meet the same surface. | Surface improved. The peg needs a credible weight on stone. The outside setting animation and the first step of the guard are still open. |
| M12 courtyard | The Spy's heel and boot upper were disappearing into the setts. | Check the slope at the back heel on the next boot pass. |
| M16 Driver | Eliminate the 35 mm surface error in the square, including in prone and downed stances. | Keep walk frames 004 and 070 for the toe roll. Measure elbow support and joint clearance in crawl. |
| M15 park | Preserve the higher lawn over district paving. | Control. Keep the eye out of the lawn when placing inspection cameras close to the soil. |

Inspect `/workspace/graphics-proof/84-contact/overview.jpg`, `m13-contact.jpg`, `m13-stone-low.jpg`, `m13-remote.jpg` and `m16-faults.jpg`. A is the rejected sand heap. B corrects the stone. The parcel check also follows the second order.

### The Sapper's trap • pass 83

Of 31 base loadouts, 20 include the trap. E07 puts the Sapper in the field without it. M01, M05, M08, M12, M15–M18, E02 and E05 start without a Sapper. The benchmark B00 counts here, separately from the 30 mission solutions.

| Field case | Coverage | What to inspect |
| --- | --- | --- |
| Place and recover | M02, M03, M06, M11 and E04. Two approaches to M03, including a 1.44 m reach alongside the wall. | Compare the empty view, fingers on the steel at 101, release at 132–134, the incoming palm at 204 and pickup at 222–238. E04 starts prone. The M03 near cuff still takes up much of the picture when sliding the trap along the wall. |
| The M10 trench | All four runs and their edge extensions. Compare `m10-ground.jpg` and `m10-handoff.jpg` at full size. Same camera for the rejected L, V and final Z hand views. | The old floor buried both hands at 120. V left the free end's rubble across the pan at 270. X split the plaster. Keep the wall rigid and drape the loose pieces. Retain the original banks as hidden body-clearance proxies. All four flat test footprints match. The contact shade fades unevenly on steeper slopes. Wall plaster still needs more surface variation. |
| Other equipped maps | M00, M04, M07, M09, M13, M14, M19, M20, M21, B00, E01, E03, E06 and E08. | Check steep angles, partial cover and the first free command on M14 after leaving the transport. E08 permits a second trap. Watch out for an old device in the new one's place when cancelling or resuming. |
| Casting and weather | Same geometry on the ground and in hand. Different cover in snow, sand and soil. | Compare the scuff and contact shade with the early pale ring and projecting clumps. The chain is jointed but turns too quickly as the peg comes upright. The scuff disappears too cleanly on pickup. |
| Guard's step and outside view | Replay the M03 solution at 99.38 s and 173.72 s. Also check M00, M02 and M13. | Open. The prone Sapper gets up to set it. The leading foot has yet to reach the pan at the first guard reaction. Keep the mission clock and tactical trigger fixed while correcting these poses and the sound. |

Start with `/workspace/graphics-proof/83-spring/` and the M02 approach. Compare against the [Higgsfield study](materials/sources/field-spring83.json) for light on worn steel, skin and snow. Inspect under the returning hands and keep the clipped and obstructed trials in the gallery.


### The radio and firing switch • pass 82

| Action | Map audit | What to check |
| --- | --- | --- |
| Green Beret, placement and recovery | 28 starting sets across the 31 maps. M16, M17 and E06 start without one. | M02 release 121 and return to inventory 338. M03 against the wall, boot height 0.24 m, snow and final device base 0.00 m. The forced prone stress pose rides up on the wall. The legal stance command moves the operator clear. Judge support with the normal standing placement. |
| Radio toggle | The same 28 loadouts. Both campaigns use I. | M06 light at 123 while the hands are withdrawing. The button needs the free hand, so the fast toggle can precede thumb pressure. M02 has three toggles. Check the fence through the pulse at 192. |
| Sapper, detonation | M06, M09, M11, M13, M14, M20, M21, E03, E04 and E06 start equipped. M19 has three remote charges in a crate and E07 has a charge and key in the pack. | M11, a planted charge 9.5 m away. Compare hand, key and blast at 78–86. The wrist follows the pressure. The wool cuff is stiff at full extension. Check the cold E07 pickup separately. |
| Overlapping orders | Immediate pickup, another drop and another pickup on M02. Prone obstruction on E04, steep look on M06. | Compare M02 at 123, 162 and 219. The camera no longer jumps. Watch for a shadow change at the right palm, particularly at 157–158 and 253–254. The fingers start closing just as ownership passes. They should bear more weight. |

Use `/workspace/graphics-proof/82-radio/` for the action frames and `wall/` for the extra low cameras. Repeat the near-plane check at the airfield when changing the grip. Compare the next trap close to a wall with its full reach out in the open. Retain the case shadow across both handoffs where possible.


### Hands in action • pass 81

Count the original seats separately from pickups and scripted grants. Across 31 base maps and 140 starting seats the action inventory lists 42 commands. This pass covers six. The camera and tool pose can change while the accepted task, target and clock stay fixed.

| Action | Initial access | Evidence and outstanding work |
| --- | --- | --- |
| Spy, syringe | 18 maps, 18 seats | M11 front and rear at frame 114, E08 rear in the dark. The thumb follows the plunger. Check the light thumb edge and the way a high collar can cover the point from the side. |
| Green Beret and Diver, knife | 31 maps, 46 seats | M02 from both sides and E04 during a second guard's shot. The front and rear contact points follow different bones. Check the free arm's weight. Check the same cut with the Diver on M02. |
| Sapper, cutters | 7 maps, 7 seats | E04's five cuts run up the weave. The wire remains in place until the breach completes. On M03 the live panel throws the Sapper back before the final cuts. Thin glints can shimmer. |
| Sapper, grenade | 12 maps, 12 seats | M11 release at frame 115. Check the grenade lever. For timing, separate the extra draw for a saved frame from a normal render. |
| Stone | 9 maps, 41 seats | E04 bare fingers open at frame 97. The ground can hide the stone. A narrow wrist seam and the prone neighbour's pack remain visible. |
| Cigarettes | 9 maps, 12 seats | E04 cloth sleeve and paper packet at frame 97. The packet rotates away correctly, but the release could use a lighter fingertip motion than the stone. |

Matched inputs, individual frames, rejected trials and first-person close views in `/workspace/graphics-proof/81-actions/`. Compare the room available to the player before and after each turn. Next compare the remote controls, decoy and trap, then switches, empty-handed tasks and changes of locomotion.

### Lights Out • control and transport • pass 92

Replay testing missed a player-facing blocker. A recorded solution can give an order to an actual soldier or switch. In the same room, a player pressing R and clicking sent only the ground coordinates. Check both paths.

| Scene | Result | Still visible |
| --- | --- | --- |
| E05 Cold Iron, C1 | The old click left k1 cuffed. In the working build the keeper walks to the switch, raises the drawbridge and returns to the bound state. Desktop and Fold taps on all three marker centres hit the canvas. The fourth objective holds with no detections. | Stonework still hides much of the room. From 15° the selected outline looks suspended against the tower. Try 120° at 60° elevation as well as the 210° Fold view. Check the neighbouring guard’s hands against the wall. |
| B00, handcuffs | The control needed a keyboard for X and R. Tested fist, pack cuffs, Control, Order and Release on touch. The first pass covered the mirrored pack with the menu. The short landscape layout now leaves 21 CSS px between the open map and the controls at 734 × 344. | The Green Beret stands over the captive. An acknowledgment can cover the guard. Inspect the boots and sleeve contacts on the ground and at takeover. |
| B00, conversation | D in tactical view gives a distraction order through a controlled soldier. Test both where the sentry turns and where the controller waits. Keep the loss alarm. | A slung rifle is visible on the man under orders. Check the cut from the weapon on the ground. |
| M00, depot | At D1 plus 2.17 s Shift+H used to lift the body. Check the hand cursor, drag, lift toggle, shoulder zoom and return. | Two hands show beside the pack. The guard’s left wrist passes through the carrier. The negative-pitch diagnostic in frame 09 exceeds the play camera clamp. Use 08 for the real shoulder view. |

**Council.** Same 14 axes as [the review loop](../AGENTS.md#overnight-hyperrealism-council-loop). A dash means no rating. C adds the following chevron and mirrored layout. The final build also preserves touch buttons while aiming and restores captive talk on D. Movement and graphics cost scores have low confidence from the sampled play captures. These are interface reviews, with no audio comparison.

| Build | Graphics | Movement | Direction |
| --- | --- | --- | --- |
| Control | 3/4/4/4/4/—/3/3/—/3/2/5/—/3 | 3.5/4.5/4/4.5/4/3.5/3/2.5/—/3/2/5/4.5/3 | 4/5/5/5/4/4/3/3/—/3/2/5/—/3 |
| A, commands only | 3/4/4/4/4/—/3/3/—/4/6/5/—/4 | 3.5/4.5/4/4.5/4/3.5/3.5/3/—/4.5/6/5/4.5/4.5 | 4/5/5/5/4/5/3/3/—/4/6/5/—/5 |
| B, target cues | — | — | 4/5/5/5/4/6/3/3/—/4/7/5/—/6 |
| C, E05 Fold for graphics and mixed scenes for movement and direction | 4/5/5/5/6/4/4/3/—/5/7/5/4/5 | 3.5/4.5/4/4.5/4/4.5/3.5/3/—/5/7.5/5.5/4.5/5 | 4/5/5/5/4/6/3/3/—/5/8/6/—/6 |

Graphics on desktop E05 rated 3/4/5/5/6/4/3/3/—/3/6/5/4/4 and on B00 touch 4/5/5/4/3/4/4/3/—/5/7/5/5/5. Local pairs and event traces in `/workspace/graphics-proof/92-orders/` under `control`, `trialA`, `trialB`, `trialC` and `final`. Use the control with the real animation clock. No new source images or texture layers.

### Lights Out • captives and rifles • pass 93

The blue dashed ring in pass 92 pointed to a guard whose head could be outside the room. Repeated the actual X, J and R orders and the M00 drag. Local comparisons in `/workspace/graphics-proof/93-contact/`. `base` and `control` use d11aa1e6, `trial` is the first moving fit, `ready` is the integrated version. Use the same subfolder on each side. Desktop 1536 × 864, Fold 884 × 734 at 2× in Chromium. Both on DGX 1 Low. Measurements of visibility and contact are separate.

| View and sample | Change seen or measured | Still open |
| --- | --- | --- |
| E05 `e05-desk-pins-2-N-ff/06-armed.png` and `10-in-motion-3.png` | At 484.05 s the man under the roof is blue. Watch him walk under the roof, then release him. The order colour goes away. Each query still respects the same control eligibility and view restrictions as the marker. | At 210° on Fold, the marker is clearer than the man. A small part can show through the wall without the full outline. |
| E05 `e05-desk-roof-2-N-cr/cold-overhead.png` and `cold-room.png` | The keeper lies inside the walls. The chair clears the fall. Moving five cases in the magazine leaves both approaches and the door free. The orange square over the boot was a wind particle. Use the six room footprints and E01 radio roof to shelter the interiors. | The room is very dark at floor level. The wood and brick repeat. Outdoor paper cards still read flat. |
| B00 `b00-desk-stand-2-N-cr/b00-wide.png` and `b00-ground.png` | The guard lies across the grass clear of the boots. He sits and braces to rise. Peak head step during control fell from 233 to 90 mm at 60 Hz. The right toe joint low point changed from −217 to +23 mm. | Joint measurements exclude the sole. The right foot speeds up on the return. The reversed rise and the pointing hand when cuffing still read poorly. Grass reaches his temple. |
| B00 `b00-desk-field-2-N-cr/poses.json` in `originalW` and `swingW` | In Chromium the rifle met the Beret on frames 50 and 51 and the wearer on 53 and 54. Trial swung through the face. Roll it after the lateral move. Triangle tests on the stock against both close bodies and headgear found no intersections in frames 33–91. Minimum gaps 3.1 and 14.9 mm respectively. | The fist looks short of the intended contact. From the side, the moving barrel and forearm overlap in projection. These checks cover one filmed approach and the unshaded mesh. |
| M00 `m00-desk-drag-2-N-cr/m00-face.4.png` and `m00-desk-dragzoom-2-N-cr/09-turn-4.png` | The eyes stay closed in transport. The issued gun stays on the ground when its owner moves. The old save format has no original position for a dead man loaded in mid-carry, so omit the missing gun in that case. | Arms still cross the pack. Changing carry mode and lowering a prone casualty can cause a visible flip. The next motion pass must check the complete release. |

Stress cases are separate from the screenshots. Forced rest at 345 B00 and E01–08 spawns, 292 eligible guards, 68 body variants. 289 received a fit. E06 tug_mg and tug_sk and E08 mg_m had no fit. Seven positions still flagged in a plan view of solids, including water and elevated posts. Inspect E02 a1, E04 ws1/sb2/wt1, E06 tug_sk and E07 fk1/fk2 in 3D before accepting. In a separate flat transfer at all 68 rigs, the lowest body point went below −8 mm in 73 of 7,956 frames on the coarse mesh. The worst was 48 mm at the machine gunner's back. Belt kit can compress through the floor. A moving carrier can still intersect the legs. No class-wide clearance claim.

Median of three 60-draw batches after ten warmups, Chromium readback included. B00 wide 10.4 → 10.5 ms, 362 → 361 calls, 1,877,769 → 1,877,317 triangles. E05 switch room 9.2 → 10.4 ms, 257 → 256 calls, 1,317,165 → 1,322,029 triangles and 194.81 MiB of tracked texture storage on both. E05 Fold switch 7.3 → 7.7 ms, 286 → 292 calls, +27,300 triangles, 189.24 → 189.25 MiB. The order matcap is created on first use. These are estimates of WebGL texture storage on the test machine. Total GPU and physical Fold memory remain unmeasured.

Independent review in the fourteen categories in `AGENTS.md`. A dash is ungraded.

| Build | Graphics | Physics and animation | Technical direction |
| --- | --- | --- | --- |
| Control | 4/5/5/5/4/—/3/2/—/3/6/5/—/4 | 3/4/4/4/4/2/2/2/—/2/4/4/—/3 | 3/4/4.5/4/4.5/3.5/2/1.5/—/2.5/5.5/5/6.5/3 |
| A, braced rise | 5/5/5/5/4/—/5/4/—/5/7/5/—/5 | 4/5/4/4/4/2/5/5/—/4/6/5/—/5 | 4/4.5/4.5/4/4.5/3.5/5/4.5/—/4.5/5.5/5/—/4.5 |
| C, roll, rest and shelter | 5/6/5/5/4/—/6/5/—/5/7/6/—/6 | 4/5/4/4/4/3/5/6/—/5/6/5/—/5 | 4/5/4.5/4.5/4.5/3.5/5.5/5.5/—/5.5/6.5/5.5/6/5.5 |

Reused the `relax56`, `prone-sleeve`, `haversack-rest` and `walnut52` Higgsfield references. No new runtime art. One credit for the separate drag study in preparation, 976.33 → 975.33.

### Moving a casualty • pass 94

M00 D1 at 332.62 s, 130 more fixed steps in the yard, then drag, shoulder, drag and release. The guard starts where he fell. The commands stay on ticks 9, 94, 172 and 252. See `/workspace/graphics-proof/94-drag/`. `control` and `base` use c7237081. `AC` uses the staged animation files. `pressure.jpg` keeps the failed AB experiment in the middle column.

| View | Evidence | Open |
| --- | --- | --- |
| M00 low side, `m00-desk-dragside-2-N-cr/poses.json` | Before, the guard started to sit up before contact. Hook the shin first for a feet-first lift, roll him around his long axis and slide to the shoulders. Both sleeves hang down by the hips. | The turn through frames 32–48 is fast. Grass can cover the fingertips. |
| M00 reverse, `m00-desk-change-2-N-cr/poses.json` | Steer the wrists from sleeves to belt to thighs. At the return to drag, the guard's largest pelvis step across ticks 219–227 in the 60 Hz flat rig fell from 407 to 18 mm. A quarter-frame interpolated root previously gave 953 mm. | The neck tilts far back at frame 118. Check the overlapping outlines of boot and gaiter near 134 and wrist and pouch near 206. |
| M00 `carrier.csv` | Measure both skinned boots separately in the level rig. During the Beret's first switch the rear boot went from 244 mm below ground to 2 mm above at its lowest. Across the reverse and release it stays within 3 mm of grade. Direct shoulder pickup and the Spy as carrier also tested. | The direct kneel still has 9 mm of trouser compression. Stairs and moving feet need a separate walking pass. |
| M00 `load.csv` | 18 paired runs of 370 ticks. Include all six squad members as the casualty, four starting directions, direct lift, two carriers, runs without physics and sub-tick interpolation. Largest one-tick head displacement after release at most 3 mm. | Body-only minimum on the Marine reaches 33 mm below the floor on pickup and 31 mm after lowering. Recheck his suit and boots, Sapper trousers and Spy hem separately. The check omits detached kit. |
| M00 `sniper-study.jpg` | Offline diagnostic with an extended loss countdown in both builds. The first trial outlived the mission at frame 170. Compare `gbpre` to `gb94` instead. Three commandos lacked the shared folded clip. The Sniper's feet no longer ride two metres up in the air, and the sling stays out of the hands. | This pair predates the carrier boot correction. The shoulder strap can show daylight. The pack props the upper back off the ground. |

Panel in [review order](../AGENTS.md#overnight-hyperrealism-council-loop), each row scored independently. A dash means no rating from those captures. These scores cover the M00 motion studies. Browser frame costs are measured separately.

| Study | Graphics | Movement | Direction |
| --- | --- | --- | --- |
| c7237081 | 3/4/5/4/4/—/2/2/—/3/—/4/—/3 | 3/4.5/4.5/4.5/4.5/3/2/1.5/—/2.5/3.5/5/—/2.5 | 3/4/5/4/4/—/2/2/—/2/5/4/—/3 |
| T and W, limp arms but standing pivot | 3/5/5/4/4/—/4/3/—/4/—/4/—/4 | 3.5/5/4.5/4.5/4.5/3/4.5/4/—/4.5/6/5/—/4.5 | 4/5/5/4/4/—/4/4/—/4/6/5/—/4 |
| Z, better turn but buried kneeling boot | 4/5/5/4/4/—/6/4/—/5/—/5/—/5 | 4/5/4.5/4.5/4.5/3/5.5/5/—/5.5/6.5/5.5/—/5.5 | 5/5/5/4/4/—/5/5/—/5/6/5/—/5 |
| AB rejected, feet through the yard and airborne on release | 2/4/5/4/4/—/1/1/—/2/—/4/—/2 | 3/4.5/4.5/4.5/4.5/3/2.5/1/—/2/3/5/—/2.5 | 3/4/5/4/4/—/2/1/—/2/4/4/—/2 |
| AC, pavement query restored and both boots supported | 4/5/5/4/4/—/6/5/—/6/—/5/—/6 | 4/5/4.5/4.5/4.5/3/6/5.5/—/5.5/6.5/5.5/—/5.5 | 5/5/5/4/4/—/5/6/—/5/6/5/—/5 |
| Sniper, separate staged comparison | 4/5/5/4/4/—/5/4/—/5/—/5/—/5 | 4/5/4.5/4.5/4.5/3/5.5/5/—/5.5/6/5.5/—/5 | 5/5/5/4/4/—/5/5/—/5/6/5/—/5 |

The AB failure came from querying the pavement without its world. The render guard caught the exception. The body lost the contact pass and rebounded on frame 287. The new test uses the real clip collections, a surface that requires the world, physics, both crew members and a save round trip. The move remains open for the awkward overlaps above.

### A landing on snow and cobbles • pass 95

**Still open.** After a shoulder carry, a dead or unconscious guard now comes down across the approach. A wounded teammate needs a different turn to meet the prone clip chest down. Check for room at the head and both heels before using the crosswise pose. Preserve it on load. Clear it when a survivor starts to crawl, receives help or stands. No change to the route, actor positions, destination checks or time available to rescue a teammate.

Compare 42f98352 with the release at the same tick and camera. The DGX1 captures are local in `/workspace/graphics-proof/95-landing/`. Desktop frames are 1536 × 864, Low. The two maps use separate 60 Hz clocks. The lift in M03 is already pending at frame zero. In M00 it starts on frame 9. The wounded Sniper is a staged rescue at (18, 30.12) on the M00 lane. The depot guard and M03 e5 use the original missions.

| Local evidence | What changed | What still needs a look |
| --- | --- | --- |
| M03, `snow.jpg`, `checks/m03-ground-ff-*.json` | On Firefox at frame 144, the left sleeve went from 13.2 mm under the snow to 1.6 mm clear. The right went from −2.5 to +0.9 mm. The shadow now follows the bones when the actor origin is still up on the carrier. | The low heel still presses 2.6 mm into the snow. Check the shadow softness on hard surfaces too. |
| M00 and M03, `overhead.jpg` and `checks/*-legs-*.csv` | In a separate M03 contact test, the two actors’ legs met in 68 samples from frames 68–151, then none. Each mesh level went from contact in 36/36 runs to 0/36. The sweep includes two carriers, five guard rigs, six commandos as casualties, four synthetic grades and 15–60 Hz. | Check a broader set of grades and interrupted lifts. On one slope a toe still presses about 16 mm into the surface. The fallen guard can overlap a dropped rifle. |
| M03 and M00, `support.jpg`, `checks/contact.csv` | At 24, 30 and 60 Hz, left hand against carried thigh or shin fell from 2,173 mesh contacts in 2,272 sampled poses and detail levels to zero. The 30 Hz hand gaps ranged from 0.2 to 11.1 mm. | Seven samples in M00 still touch the Beret's own tunic. This is a check of specific parts. It does not cover every contact. |
| M00, `shoulder.jpg`, `decisions.jpg`, `checks/landing.json` | The Sniper's lowest measured boot went from 929 mm to 1.1 mm below the road. Keeping the No. 4 slung through the transfer avoids a sudden appearance at the end. At frame 177 the right foot changed direction by 1.6° on the broken control, 114.6° on a rejected trial and 5.9° in the revision. | The stock rides high on the pack. Two oblique pickups outside the 456-sample rifle sweep still brush the stock. The open vent of the smock stretches between the thighs. |
| M00 and M03, `arms.jpg`, `checks/wrists.csv` | The first elbow fix kept the forearm above the raised knee but left the hand sharply folded. Open the palm as the weight comes off, unwind the returning fingers and share the turn with the forearm. Peak axial twist on the static guard test dropped from nearly 180° to 106.5°. | A moving Spy's right wrist reaches 130.6° at 24 Hz. Check the reach during the first part of the turn. |
| M00, `pickup.jpg` | The Sniper's rolled forearms now clear his own jacket and pack. Across 240 sampled poses at 24, 30 and 60 Hz, neither arm cut into his own head, torso, opposite arm, pack or rifle. | The two men’s sleeves now meet for longer. Look at the Beret on frames 31, 33 and 34 and the Spy on 31–34. The near arm still moves fast. |

The sheet `study.jpg` reuses the [Higgsfield drag reference](materials/sources/field-drag93.json) for the brace and hand spacing. Pass 93 cost one credit, reducing 976.33 to 975.33 at that time. No new generation or runtime art in this pass. `field.jpg` includes control shots at the B00 restraint and E05 bridge switch. The measured rates describe DGX1, including an emulated fold viewport. These checks do not establish physical phone performance.

Independent scores in the [14 review categories](../AGENTS.md#overnight-hyperrealism-council-loop). A dash marks a category the reviewer could not judge from the takes. No sound score from silent footage. The comparison includes the staged wound. Movement and direction rated gameplay readability only.

| Take | Graphics | Movement | Direction |
| --- | --- | --- | --- |
| 42f98352 | 3/4/5/4/4/3/2/2/—/2/—/5/—/3 | 3.5/5/5/4.5/5/4/3/2.5/—/3.5/5.5/5.5/—/3.5 | 4/4.5/4.5/4.5/4.5/3.5/2.5/2/—/3/5/4.5/—/3 |
| Roll first, rifle returns late | 4/5/5/4/4/3/5/5/—/5/—/5/—/5 | 4.5/5.5/5/4.5/5/4/4.5/5.5/—/5/6.5/5.5/—/5.5 | 4.5/5/5/4.5/4.5/3.5/5/5/—/5/5.5/5/—/5 |
| Sling retained, elbow through knee, pinched wrist | 4/5/5/4/4/3/5/4/—/5/—/5/—/5 | 4.5/5.5/5/4.5/5/4/5/5/—/5/6.5/5.5/—/5.5 | 4.5/5/5/4.5/4.5/3.5/5/5/—/5/6/5/—/5 |
| Elbow clears knee, wrist follows arm, jacket cleared | 4/5/5/4/4/3/5/4/—/5/—/5/—/5 | 4.5/5.5/5/4.5/5/4/5.5/5.5/—/5.5/6.5/5.5/—/6 | 4.5/5/5/4.5/4.5/3.5/5/5/—/5/6/5/—/5 |

All three reviewers kept the revised lowering motion. In the direct pickup the carrier’s hand still shows through the Sniper’s tunic at the seat. See frames 42–54 in the low M00 side view, particularly frame 44. It was there before this pass and is now easier to see. During the return turn, the guard also appears to support his own weight briefly. Both need another grip pass.

### Lowering a guard • pass 96

**Improved, still open.** With a guard over his shoulder, stop the Green Beret or the Spy and watch the last half second from the side and from above. The guard used to lift his head like a man standing up. His chin now drops with his chest and the free forearm lags behind. The carrier starts releasing the near thigh 56 ms later, clears long coat hems higher and keeps the other palm near the turning shoulder. The order still takes 800 ms. This change applies to the sideways landing of a dead or unconscious guard. The prone teammate has a different handoff.

Compare 05b060b1 with the new motion on DGX1. The local folder is `/workspace/graphics-proof/96-support/`. The reel `/workspace/zoom-clips/shadow-six-guard-support-96.mp4` uses the same lens, simulation tick and playback speed on both sides. Use the [Higgsfield field study](materials/sources/field-drag93.json) for the hanging arm and the brace at the hip. It cost one credit in pass 93. No new generations, textures or geometry here.

| View or measurement | What changed | Open issue |
| --- | --- | --- |
| M00 yard, frames 168–181 | The head went from 8.7° up to 8.2° down relative to the chest at frame 172. The free forearm went from 44° to 25° off vertical. The Beret's mean right-hand gap fell from 71 to 20 mm on frames 176–181. | The hand is farther away on the approach to the knee. The sentry still briefly appears to stand. Peak head travel increased from 179 to 181 mm per tick. |
| M03 after B2, frames 84–101 | On frames 92–97 the same gap fell from 65 to 16 mm with the Beret and 80 to 30 mm with the Spy. See `support.jpg` and `checks/hands.csv`. | From above, frame 96 still has daylight at both palms. The coat hem is rigid. At 86–94 the lower boot is about 16–18 mm above the sampled snow surface. See `checks/plant.csv`. |
| M03, 26 guards × two carriers × 26 ticks | In the offline triangle test the number of poses with any measured intersection fell from 346 to 6 at LOD0, 234 to 2 at LOD1 and 276 to 52 at LOD2. No new pair of body parts crossed in the sampled poses. | At LOD0 the e8 and e22 guards' own hands still catch their thighs near rest. At LOD2 the Spy's left arm touches his own leg at frames 96–97. Peak wrist twist rose from 1.94 to 2.04 radians. |
| Slopes and 20, 30 and 60 Hz draws | Over 376 additional poses, affected draws went from 41 to 1. | Two contacts remain on the steep incline, where the carrier's arm meets his bent knee. |

`checks/collision.csv` compares body regions grouped by skin weights, including the carrier's hands and forearms against the guard, plus each man's arms against his own legs. The three mesh levels share posed bones. This measures mesh clearance independently of runtime detail switching. It excludes separate props and walls. A gap is the nearest hand surface to the guard. It cannot show how much weight the hand carries.

The three reviewers compared M00 and M03 at matched clocks. Scores follow the [14 review categories](../AGENTS.md#overnight-hyperrealism-council-loop). A dash marks a category they could not assess in the comparison.

| Take | Graphics | Movement | Direction |
| --- | --- | --- | --- |
| 05b060b1 | 4/5/5/4/4/3/3/3/—/4/—/5/—/4 | 4.5/5.5/5/4.5/5/4/5/4.5/—/5/6.5/5.5/—/5 | 4.5/5/5/4.5/4.5/3.5/4.5/4/—/4.5/6/5/—/4.5 |
| N, later release and yielding chest | 4/5/5/4/4/3/4/3/—/4/—/5/—/4 | 4.5/5.5/5/4.5/5/4/6/5.5/—/5.5/6.5/5.5/—/5.5 | 4.5/5/5/4.5/4.5/3.5/5/5/—/5/6/5/—/5 |

Keep the head and forearm motion. The longer release in the first trial caught the knee. A second trial cleared the two featured guards but broke the wider sleeves. The third twisted the Spy's wrist to 3.01 radians. Fit the first boot plant and the hand behind the shoulder next. The separate rescue pickup still needs clearance at the seat of the tunic.

### Holding a ground drag • pass 97

**Improved, open.** With body dragging enabled, use Shift+H beside a fallen guard or a wounded teammate. Lift the shoulders clear and order a turn. The commandos used to straighten their legs, bring the knee up through the grip and leave the person on the ground behind them. The hands now follow the shirt at the upper arm. The back foot plants as the front foot steps under the load on release. A second ground sample seats the hips on the inside of a turn and changes the pitch of the chest with the slope.

Compare 043868c1 with the new motion in `/workspace/graphics-proof/97-drag/`. Start with `corner.jpg` for the turn or `/workspace/zoom-clips/shadow-six-ground-drag-97.mp4` for the complete action. `iterations/` includes the unsuccessful trials. The pass 93 Higgsfield study shows a loose wrist, yielding chest and bent knees. The clenched fists still need a visible fold of cloth to hold.

| Offline check | Before → after, affected poses / samples | Still visible or outside the sample |
| --- | --- | --- |
| M00 ground hold, six commandos | 485 → 0 / 485. Median closest hand to sleeve distance 3.6 mm after. | Fingers still look stiff. The sleeve does not bunch in the grip. |
| M00 backward walk, six commandos | 576 → 0 / 576. The worst hand gap fell from 347 to 12 mm. | The guard’s heels still need more drag. |
| M03 winter guard, Beret and Spy | 130 → 0 / 130. Median 9 mm, maximum 26 mm after. | The shorter reach is visible against the greatcoat. |
| M00 wounded squadmate, ten pairings | 157 → 0 / 160. Two rescuers, each with the five other commandos. | The hands clear the pack early when the wounded man rolls back over. |
| M00 guard fixture, 99 enemy outfits × two carriers × four frames | 792 → 1 / 792. No arm across the other body in the revised sample. | The remaining self contact on `mg_v04` at tick 80 is between crossed webbing triangles grouped with the two shoulders. |
| Turn on three slopes, 20, 30 and 60 Hz, plus level control | 257 → 0 / 260. The first revision still put helmets together in 61 poses. | Sampled grades up to 21% on each axis. Steps, walls during a reversal and uneven rubble need more tests. |
| Same moving tow, simpler bodies | Middle mesh 240 → 0 / 240. Far mesh 230 → 144 / 240. | At the coarsest level the Beret’s right fingertips touch the sleeve triangles and forearms meet the low-detail coat on the Spy, Sniper and Driver. Keep the hands on the near surface through zoom. |
| Release from the ground drag | 300 → 0 / 350 across the yard, winter guard and ally. | The heels move forward and back too fast. The lead boot still shifts during the last blend to idle. |

These are posed mesh checks. They group triangles by dominant bone, approximate the clothing displacement and ignore adjacent joints. A positive gap does not show that a hand actually takes weight. See `checks/sleeves.csv`, `variants.csv` and `inclines.csv` for per-frame flags. A separate regression in `drag-scene.test.mjs` uses the real weights to check both rescuers' arms against their legs and the guard’s torso, the fingers against the upper sleeves and the turn across a bank.

**Retain the failed frames.** At M00 frame 24 the two fingertip gaps at the shins fell from 41 and 35 mm in trial M to 9 and 4 mm in R. At 38–48 both hands still come off as the guard turns. His own forearm crosses the head and jacket. The grounded tow results exclude that pickup and exclude switching to the shoulder. In the switch test 96 of 108 transfer samples and 18 of 18 shoulder holds still flag contact. Compare the full rows before closing either action.

The three reviewers scored matched DGX1 frames in [council order](../AGENTS.md#overnight-hyperrealism-council-loop). Dashes indicate unobserved categories. The later bank correction has separate checks. The scores are for the yard.

| Take | Graphics | Movement | Direction |
| --- | --- | --- | --- |
| 043868c1 | 4/5/5/4/4/—/4/3/—/4/5/5/—/4 | 4/5/5/4.5/5/3.5/3.5/3/—/4/5.5/5.5/—/4 | 4/4.5/5/4.5/4/3.5/3/2.5/—/3.5/5/4.5/—/3.5 |
| Y, wider stance | — | 4.5/5.5/5/4.5/5/3.5/5.5/5/—/5.5/6.5/5.5/—/5.5 | — |
| L, recovery step | — | — | 4.5/5/5/4.5/4/3.5/4.5/4/—/4.5/6/5/—/4.5 |
| R, shin guide and braced tow | 4/5/5/4/4/—/5/3/—/5/7/5/—/5 | 4.5/5.5/5/4.5/5/3.5/6/5.5/—/5.5/6.5/5.5/—/5.5 | 4.5/5/5/4.5/4/3.5/5/4/—/4.5/6/5/—/4.5 |

Keep the loaded stance and foot plant. All three called out the unsupported rotation between the shin guide and the shoulder grip. Track one hand along the hip and correct the free arm before revisiting the shoulder switch.

### Rolling a guard into a ground drag • pass 98

**Improved, open.** Watch the arm nearest the belt. With Shift+H the rescuer now opens the guard's elbows before turning the shoulders, reaches over the hip and lets the wrist fall as the other hand comes in. He still looks like he loses his purchase for part of that handoff. Compare the arm against the belt from above as well as from boot height.

- **Field references.** Compare the spread stance in the [casualty recovery exercise](https://www.dvidshub.net/image/10158305/soldiers-demonstrate-casualty-recovery-techniques) with the grip in the [synthetic wardrobe study](materials/sources/roll98.png). Keep the weight low. The hand and shoulder have to travel on different arcs.
- **Matched sample.** In the M00 yard fixture, substitute all 99 enemy outfits on the same prone mark. Repeat with the Beret and Spy. At ticks 20 through 68, step four, 1,434 of 2,574 poses in the previous pickup registered a crossing. Zero in this one. Checking every tick from 12 through 73 gave 6,932 → 0 affected poses in 12,276 samples on the near model, including a separate recheck of all 372 poses wearing the final three tab repairs. Of the 6,932 flagged poses, 6,884 involved an arm and 781 had contact across bodies, including headwear. At the start of the hold the median hand to upper sleeve distance was 3.9 mm. That says little about the earlier transfer.
- **Limits.** Tests group rendered triangles by dominant joint. They omit adjacent joints and the upper arm's seam at the torso, approximate cloth motion and cannot establish a load-bearing grip. The check covers this approach on level ground. Keep the unresolved distances, steeper turns and switch to a shoulder carry from pass 97 open.
- **Clothing and equipment.** On six gunners the long canister had part of its weight on the arm. It now hangs as one rigid piece between the belt and chest. The landing test includes the case before the body settles. The old tip reached 37 mm below the yard. In the new take it clears the paving by 4 mm at tick 52. The heels still rise together over the case at 42–48. Three outlying pairs of tabs reached across the throat or sleeve on `mg_v04`, `rifleman_v15` and `afrika_v08`. Following the nearest vertex stretched an edge across the neck seam. Weighting by the triangle under the stitch kept the longest near-model span to 41 mm across six test poses. On the far mesh the smock can still separate by 16 mm in a prone aim.
- **Cost.** The grip uses small sets of skin weights and tests the cloth near each palm. The gunner adds one joint. There is no additional material, texture or draw for either repair. On DGX1 Low, one matched Chromium pass through M00 took 9.2 → 9.9 ms median for update, render and a one-pixel readback. M03 took 11.3 → 11.6 ms. The first expensive grip frame went from 44.8 → 10.6 ms in M00 and 50.1 → 13.2 ms in M03. Other cold frames still reached 22 and 27 ms. The desktop viewport was 1536 × 864. The fold measurements in the gallery use the same host.
- **Proof.** `/workspace/graphics-proof/98-roll/` on DGX1. Compare `field.jpg`, `firefox.jpg`, `case.jpg` and the rejected takes under `iterations/`. `/workspace/zoom-clips/shadow-six-pickup-98.mp4` compares the turn at the same clock on both sides.

The three independent reviewers saw the same framed poses in the yard, on the ice and with the gunner substituted in the yard. Scores follow the [council order](../AGENTS.md#overnight-hyperrealism-council-loop). Dashes indicate unassessed categories. These ratings cover the motion before the small final tab adjustment.

| Take | Graphics | Movement | Direction |
| --- | --- | --- | --- |
| 1959f407 | 4/5/5/4/4/—/4/3/—/4/5/5/—/4 | 4/5/5/4.5/5/3.5/3.5/3/—/4/5.5/5.5/—/4 | 4.5/5/5/4.5/4.5/4/4/3.5/—/4/5.5/5/—/4 |
| M4, early clearance | 4/5/5/4/4/—/5/4/—/5/6/5/—/5 | 4/5/5/4.5/5/3.5/4.5/4/—/4.5/6/5.5/—/4.5 | 4.5/5/5/4.5/4.5/4/4.5/4.5/—/4.5/6/5/—/4.5 |
| Xf, trailing wrist | 4/5/5/4/4/—/6/4/—/5/6/5/—/5 | 4/5/5/4.5/5/3.5/5/4.5/—/5/6/5.5/—/5 | 4.5/5/5/4.5/4.5/4/5/4.5/—/5/6/5/—/5 |

All three preferred the lower wrist. In M00 the open palm still reads as a wave around tick 40. Follow the near hand at 44–48 and the Spy's hand at 30–36 in M03. Next keep one palm loaded through the transfer and let the heels take more weight.


### From river to pavement • pass 99

- **Survey.** Compare the ladders and stairs in the [Paris riverbank survey, p. 3](https://www.haropaport.com/sites/default/files/media/documents/Note_APUR_Prescription_berges_Seine.pdf#page=3) with the [wet iron study](materials/sources/wet-ladder.png). The ironwork now follows the coping. Look for rounded returns, bolts, wear on the rung tops and oxide below the high water mark.
- **Where to cross.** In M15 the river and the street share a navigation datum. A straight path could carry the Marine up nearly three metres of solid wall in one tick. A walker mask now separates the banks. A scan of wet to dry neighbours dropped from 2,578 to 63 across the three stair flights. Of 44 decorative ladders, 38 have safe approaches after moving eight away from obstructions. Use a surface swimmer. Keep bridge, hull and sight tests separate.
- **Check both directions.** All 76 approaches worked in the Paris browser fixture. Try the movement keys at the foot and at the top, release mid-climb, then repeat with a destination and a save partway. The 136 wall crossing peaked at 2.854 → 0.011 m of vertical motion per tick. The live shoulder camera's largest step fell from 3.411 to 0.063 m. At the other bank (383) pilot B flipped one wrist 0.821 m on dismount. The revised scull and release cut that to 0.130 m. The lead ball joint at 136 missed its landing target by 146 mm in C and less than a millimetre in the final take. Neither test bounds sole or fingertip penetration.
- **Tapes.** Recheck the whole swim on both sides of the change. The M15 Marine uses the Orsay and Concorde steps. He can still make the crossing without climbing a ladder. The M16 canal route uses its existing banks. Follow up on the exposed transition from deep to shallow water. Neither solution needs commands moved.
- **Playback cost.** DGX1 Chromium Low, 1536 × 864. Median warm frame including readback at the wall 22.90 → 22.45 ms, at the iron survey 21.6 → 24.9 ms and at tactical distance 18.7 → 19.0 ms. Survey 1,342 → 1,344 calls and 3.31 → 3.33 M triangles. Peak texture estimate 651.02 → 651.03 MiB. Firefox at the survey 32 → 37 ms, tactical 29 → 29 ms. These are fixed camera samples. Recheck the cost in motion on a phone.

The [council](../AGENTS.md#overnight-hyperrealism-council-loop) compared the quay wall, ladder, top step and live shoulder camera. Dashes indicate unassessed categories.

| Take | Graphics | Movement | Direction |
| --- | --- | --- | --- |
| 4fe38a87 | 3/4/5/4/5/3/1/1/—/2/3/5/5/3 | 3.5/4.5/5/4.5/5/4/1.5/1/—/2/2.5/5/5/2.5 | 4/5/5/4.5/5/4/2/2/—/3/3/5/5/3.5 |
| B, persistent wake | 4/5/5/4/6/3/4/4/—/4/5/5/5/4 | 4.5/5.5/5/4.5/5.5/4.5/5/4.5/—/5.5/6.5/5.5/5/5.5 | — |
| Rounded irons and staged exit | 5/6/5/6/6/5/6/6/—/6/6/6/5/6 | 5/6/5/5.5/6/4.5/6.5/6/—/6.5/7/6/5/6.5 | 5/5.5/5/5.5/5.5/4/5.5/5/—/5.5/7/6/5/5.5 |

Open at 136 in both builds, the green selection ring projects onto empty masonry. Check the speargun suspension at tick 97, grip at 330, knee at 454 and the dark suit against the shaded bank at 383. Revisit these with the boat in front of the swimmer.


### Wet boots on iron • pass 100

- **Marine.** Swim to station 136, climb out, stow and draw the harpoon. Repeat on the far bank at 383 and check both the tank suit and the field jacket. The old swim hold could pass through his belt on recovery. The replacement uses a common back mounting through the stroke and the climb. A leather sling joins the actual eyes on the gun, follows the bent back, then lifts off with the draw. Compare the [sling](materials/sources/field-sling.json) and [quay](materials/sources/wet-ladder.json) studies. Reused both, 975.33 credits before and after.
- **Checks.** Intersect the stowed weapon with the deformed near body using triangle tests on four M15 runs. Found 244 crossings in 791 sampled poses on 9607aa47. Reject J, which still crossed four times on descent. The revised fit cleared 2,367 visible weapon poses and 2,291 visible sling poses. Also swept 49 samples of ten clips on each of two suits. These checks exclude occluded LODs and do not certify every mid-draw finger contact.
- **Listen.** On the way up, each foot breaks the surface once, the soles take twelve iron steps, then two on stone. Check the reverse on the other bank. The sounds follow moving feet, including when the player lets go of a key. No new hearing events for the patrols. The local listening study uses fixed samples at the recorded gains, rates and times. Assess the placement separately from the final mix.
- **Read the order.** The marker, ring and path follow the water under a bridge, the deck above it and the vertical leg at the ladder. Fade the hidden line and shorten the vertical leg as the shoulder fills the screen. Check the river side in daylight and the opposite wall in shade. The butt still stands well off the suit. The belt turn looks angular and the step rhythm too regular. The moored launch can still obscure the ring. His upper hand still looks rigid at the coping and dark cloth loses separation against the iron.
- **Cost.** In the matching M15 Low shoulder frame the near sling adds one draw (1,297 → 1,298) and 2,416 triangles. It shares the existing fibre maps. Estimated texture storage stays at 637.25 MiB in that run. Separate the paused camera with readback from continuous play on the desktop and fold layouts. Local captures under `/workspace/graphics-proof/passage/` include `seine-mount.jpg`, `ship-marker.jpg` and `rung-sound.jpg`.

[Council](../AGENTS.md#overnight-hyperrealism-council-loop) scores in rubric order. Movement assessed the first clean crossing, K. Graphics and direction checked the later strap fit before the last shoulder path adjustment. A dash means unscored.

| Take | Graphics | Movement | Direction |
| --- | --- | --- | --- |
| 9607aa47 | 5/6/5/6/6/5/6/5/—/5/5/5/5/5 | 5/6/5/5.5/6/4.5/6.5/6/2/6/6.5/6/5/6 | 5/5.5/5/5.5/5.5/4/5.5/5/2/5/6/6/5/5 |
| J, reject | 5/6/5/5/6/5/6/5/—/5/7/5/5/6 | 5/6/5/5.5/6/4.5/6.5/6.5/4/6/7.5/6/5/6.5 | 5/5.5/5/5.5/5.5/4/6/5.5/4/5.5/7/6/5/5.5 |
| Refitted | 5/6/5/6/6/5/6/6/—/6/7/6/5/6 | 5.5/6/5/5.5/6/4.5/7/7/6/7/7.5/6/5/7 | 5/5.5/5/5.5/5.5/4/6/5.5/5.5/6/7.5/6/5/6 |

### The Marine at the slipway • pass 101

- **Compiègne.** The Marine crosses the central basin between S2 and S1. At S2 the old bed rose through the black suit and the paving stopped just below the water. Keep the shallow approaches in the grid. Grade the visible stone and terrain together. Detect water and support both boots against the actual triangles. When the legs rotate into the stroke, use a compact set of support points from the skin. This only changes how the Marine looks.
- **References.** Study the old paving at [Le Cellier](https://www.lecellier.fr/decouvrir-et-sortir/patrimoine-et-tourisme/patrimoine/bords-de-loire/cale-francis-poul-ex-cale-de-clermont/) and the wet steps in [Lhermitte’s Paris quay](https://www.musee-orsay.fr/fr/oeuvres/sur-lescalier-dun-quai-inonde-paris-51780). Compare the [Higgsfield slip](materials/sources/canal-landing.json) with the first kick. Borrow the darker joints and the iron ring. Use the existing stone maps with a separate weathered face on each block. No photo or reference image ships to the client.
- **Proof.** Play the diver’s recorded approach, equipment change and return at 60 Hz. Test the two wet ramps in free play too. In 57 matched views on DGX1, the camera and the diver’s orders, stance and horizontal positions agree. Of 241 sampled poses, 166 penetrated by more than 5 mm before. C still failed 85 times. The revision had no such failures, with a worst measured depth of 0.91 mm. The left hand moved 634 mm in one tick on the old first kick. The new first kick moved it 22 mm. This comparison samples the skinned vertices, including fins. It cannot certify all positions along a shore.
- **Cost.** Reject the first footing index. One boot near a ring could test thousands of triangles against every nearby vertex. Measure the same final step with the 1.5 m road bins and with separate 5 cm bins for the stone lip and fittings. Direct Node contact test on DGX1, 100 calls on the field rig at (50.057, 120.471), 425 ms to 19 ms. Test the returned heights against the full triangles at both ramps, including cell boundaries. This isolates one query path from whole-frame GPU costs.
- **Water.** Reduce the hard rim and double refraction close to a submerged subject. On Low, use three depth samples to find the bank in the refraction buffer. Fade reflections near screen edges. The water still has conspicuous glints on the west approach. The wall return is square and the hands need more disturbed water. The gun rides high, diving gear appears in one tick and the return to a crawl is quick. Inspect `graphics-proof/basin/waterline-cr.jpg` and `graphics-proof/basin/first-kick.jpg` locally. The latter ends on trial L.

[Council](../AGENTS.md#overnight-hyperrealism-council-loop) scores in rubric order. A dash means unscored. Assessments used the saved Chromium views, contact data and fixed-camera costs before the moving benchmark. Reject C for the body turn and I for the extra fins.

| Take | Graphics | Movement | Direction |
| --- | --- | --- | --- |
| 592e03e7 | 3/4/5/4/4/3/3/2/—/3/5/5/7/3 | 3/4.5/5/4.5/4.5/3.5/2/1.5/—/2/4.5/5/6/2.5 | 4/4.5/4/4/4.5/3.5/3/2/—/3/5/4.5/5.5/3.5 |
| C | — | 3.5/5/5/4.5/4.5/3.5/3/3/—/3.5/5/5/6/3.5 | 3/4/4/4/4.5/3.5/2/1.5/—/2/4/4/5.5/2 |
| I | — | — | 5/5/5/5/5/4.5/5.5/5.5/—/5/4.5/5.5/5.5/5 |
| M | 5/6/6/6/5/5/6/6/—/6/6/6/5/6 | 5/6/5.5/5.5/6/5.5/6/6/—/6/6.5/6/5/6 | 5.5/6/5/5/5.5/5/6/5.5/—/6/7/6/—/6 |

### Unfold the boat • pass 102

- **Reference.** In [Dinghy Drill](https://www.awm.gov.au/collection/C189482) watch the cover open, the hand on the fitting and the tube pressing against the body. Compare with the [wrist study](materials/sources/raft-valve.json) at deployment tick 87. A real drill takes much longer. Keep the short game actions, the recorded landings and the simulation clocks.
- **Construction.** Shape the carrier, webbing, pull handle, coated tube and seams in the world. Let the hull grow under the hand. Crease the skin around the rising front, compress the patch and fit the paddle across the folded length. Use [boat.py](materials/boat.py) for a repeating half metre of rubber with linked reflectance, roughness and normal slopes. The 512 square data texture takes about 341 KiB with block compression and mips, or 1.33 MiB as RGBA8 with mips. Both Higgsfield images stay in the source tree.
- **Pose.** Keep the harpoon on its original sling. A narrower packet bears against the shoulder blade and seat. Its pitch follows the skin and the two air bottles. Bring the knees apart and leave space for the elbow and the near tube. Use the bed under the boot and the changing waterline to guide the reach. On M02 the old recovery wrist could miss the valve target by 657 mm. Peak left wrist travel per tick over deployment and recovery fell from 284 and 307 mm to 90 and 77 mm. The handoff to the hip is still quick.
- **Rejected.** Moving the gun opened space but failed the cheek and forearm tests when he drew it from prone. Retain the previous weapon motion. A fixed shoulder mount let the pack cross the hip. Watching the hip pouch beyond the pack edge made the load kick out during a run. Refine the footprint so that the biggest single step relative to the shoulder in that sprint drops from 23 to 5.3 mm. In 1,644 poses each on the base and close rigs the packet and webbing cleared the body and harpoon, including the dive and the transition down to a crawl.
- **Test.** Reconstruct 11 launches and 14 recoveries at the recorded distances, depths and angles from M01, M02, M03, M13 and M19. Sample the rig at 60 Hz with the same wave clock. At 5,689 samples the tracked contacts clear the overlapping paddle, knee and tube cases from the earlier trials. This test cannot establish contact between every finger and every moving fold. The fixed external view is the control for the changed eye motion. Compare `graphics-proof/unfold/eyes-ship102.jpg`, `step-102.jpg` and `sling-102.jpg` locally.
- **Keep open.** The right fingers need to close around the handle before lifting and the left hand leaves too soon, especially at recovery tick 198. The triangular folds at 145–180 and the gap under the bracing palm reduce the impression of weight. Check the slung gun against the cap in profile. The side view alone does not establish whether they touch.

[Council](../AGENTS.md#overnight-hyperrealism-council-loop) in rubric order. Compare the real M02 eye and bank views. Dashes indicate untested categories. The movement reviewer used fixed readback timings. Do not compare eye-view draw counts across different views.

| Take | Graphics | Movement | Direction |
| --- | --- | --- | --- |
| 4fc44812 | 3/4/5/3/5/4/2/2/—/2/2/4/3/3 | 3/4.5/5/3.5/5/4/1.5/1.5/—/2/3/4.5/4/2.5 | 4/4.5/5/3/5/4.5/2/2/—/2.5/3.5/4/—/3 |
| Trial 39 | 5/6/5/6/5/4/4/3/—/5/7/6/—/5 | 5.5/6.5/5.5/6/5/4.5/6.5/5.5/—/6.5/7/6/7/6.5 | 5/5.5/4.5/5.5/5/4.5/5/4/—/5/6.5/6/—/5 |

### From the shoulder to the bank • pass 103

- **What broke.** [The previous build](https://github.com/jaher/shadow-six/commit/b81c226b085530112de2d740f82403bb9abe4607) sent the handle 785 mm from the shoulder at launch tick 12. His arm reaches about 526 mm. At recovery the carrier returned to his back before he could take the weight. Holding that shot still exposed another failure. Every display frame added the pull to the hull pitch again.
- **Change.** Use the [lifting study](materials/sources/raft-lift.json) for the bent knuckles, opposing thumb and bracing palm. Put the loop on the free side of the sling. Turn the load around the left shoulder before extending the arm. Start and finish on the moving carrier. Follow the weight in the eye view only where there is room. Keep the rolled hull on the landing through the exchange. Leave suspension to the boat between simulation steps.
- **Rejections.** The first side view concealed an open sleeve. A higher view looked down inside the collar. A late test with the moving bow 106 mm above the bank caught three frames of hull through fingertips. Check both the standing water and the low shore. Constrain the roll first and let the swell take it as it opens.
- **Hold test.** Render each of 228 held poses twelve more times across eleven launches and fourteen recoveries. In 69 of the originals the hull moved more than 0.1 mm or turned more than 0.01°. None did in the revision. Compare the wrists, waterline and bow from the same camera. Do not infer ground contact from the view through the Marine’s eyes.
- **Keep open.** The right hand braces briefly and still reads light from the far side. The sling and the harpoon move more rigidly than the pack. Finger shadows, the angular last fold and the seam where rock meets snow need work. The next shot is the Marine pulling himself over the M16 coping.

[Council](../AGENTS.md#overnight-hyperrealism-council-loop) scores for the M02 launch and recovery in rubric order. Dashes mark missing evidence, including sound. These scores refer to the takes reviewed before the final bank adjustment.

| Take | Graphics | Movement | Direction |
| --- | --- | --- | --- |
| Pass 102 | 5/6/5/7/5/3/5/3/—/6/7/6/—/6 | 5.5/6.5/5.5/6/5/4.5/5.5/4/—/5.5/7/6/—/6 | 5/5.5/5/5.5/5/4.5/5.5/4.5/—/5.5/7/6/—/5.5 |
| Left loop and following camera | 5/6/5/6/4/—/6/5/—/6/7/6/—/6 | 5/6/5.5/5.5/5/4/6/4.5/—/5.5/6/5.5/—/5.5 | 5/5.5/5/5.5/5/—/5.5/5/—/5.5/6.5/5.5/—/5.5 |

### Weight across the canal edge • pass 104

- **Comparison.** Keep the authored M16 run through S1 and S2. At (50.3, 120.6) the heels extended over the water. A straight slope fit put the forearms 186 and 226 mm off the stone at tick 203421. Drawing a held pose again finished the whole tilt blend in one frame and moved a foot by 158 mm at 203404.
- **Load.** The [Higgsfield pull study](materials/sources/canal-support.json) separates the supporting knee and hand. Swing the knee outside the elbow. Spread the left fingers, lean onto the palm and ease the chest forward. Use cross sections through the actual skin to tip the pelvis, stop the foot at toe contact or let it trail in water. Darken only the dry side. The chest clearance at 203410 drops from 29 to 4 mm. The forearms at 203421 sit 33 and 16 mm up. No measured joint drift on 127 held redraws.
- **Rejections.** A dropped root put the knee 68 mm into the setts. A second fit left a stiff heel. The first reversed pull put the muzzle 44 mm through the ground. The diver caught the edge of a fin on the other slip. Keep the finer sleeve, bag and fin samples. Recheck a rise and a descent on both grades.
- **Harpoon.** Grasp the mounted shaft before swinging forward. Leave out the Thompson roll. Trace 113 frames against the Marine’s skinned triangles in weapon space. Contacts were confined to the right hand and fingers before the grip shader. This does not certify fingertip contact on screen.
- **Still open.** The right foot moves 174 mm in a tick early in the descent. At 203384 the wrist moves 149 mm. The shaft passes close to his cheek and the elbow fold pinches. The far shin, weak shadow at the fingers and lack of runoff still stand out. Inspect those moments from the water in `draw.jpg` and from the road in `apart.jpg`. The waterline, wakes, vertical ladders and vessel handling have separate checks.

[Council](../AGENTS.md#overnight-hyperrealism-council-loop) on matched M16 Low views. The reviewers did not hear audio. The final visual votes preceded the instrumented runs.

| Take | Graphics | Movement | Direction |
| --- | --- | --- | --- |
| Pass 103 | 4/5/6/5/6/3/3/2/—/3/6/6/—/4 | 4.5/5.5/5.5/5/5.5/4/3/2/—/3.5/5.5/5.5/—/4 | 4/5/5/5/5.5/4/3/2/—/3/5/5/—/3.5 |
| Press, rejected | — | 4.5/5.5/5.5/5/5.5/4/4.5/3.5/—/4.5/5.5/5.5/—/4.5 | — |
| Palm and rise tests | — | 5/5.5/5.5/5/5.5/4/6/5.5/—/5.5/6/5.5/—/5.5 | 5/5.5/4.5/5/5.5/4/5.5/5/—/5/6/5.5/5/5 |
| Grasp and brace | 5/6/6/5/6/3/6/5/—/6/7/6/—/6 | 5/5.5/5.5/5/5.5/4/6/5.5/—/5.5/6/5.5/—/5.5 | 5/5.5/4.5/5/5.5/4/5.5/5.5/—/5.5/6/5.5/—/5.5 |

### The Spy takes a uniform • pass 105

- **Coverage.** The M03 control lost both wrists outside the eye view throughout the 268 active ticks. Check both sides of that line, the inventory uniform, dressing under cover and the M16 balcony. The other clotheslines are in M05, M07, M15, M17, M21 and E02. The M16 rack turns 15° on the upper level. Walk up before comparing the views. The first balcony test started at street height and is excluded.
- **Tailoring.** In the [Higgsfield study](materials/sources/linen.json) look where the shoulders pull on the pegs. Compare the [tunic](https://www.awm.gov.au/collection/C104954), [trousers](https://www.awm.gov.au/collection/C119854) and [split peg](https://collections.museumsvictoria.com.au/items/257831) with the dress collar, pockets, fly, hem and posts. [Bake](materials/laundry.py) the weave, seams, wear, normal and occlusion/roughness/metallic maps together. The three WebP files weigh 363,364 bytes. Keep the 1,732,022-byte reference out of the build.
- **Action.** Turn with the side step and look down as the load moves to the forearm. She catches the band on the way up, leaves the cap in her other hand while she reaches and seats it after dressing. Keep the cloth against the ball of the hand at the peg. Bend both legs of the trousers over the sleeve. Ease the free ends into a folded shape while leaving them responsive to wind. The same shirt used to blow through the cap at tick 260.
- **Rejected.** Earlier poses put the palm through the lens, held the cap in the air and let a finger out through the trousers. Turning the wrist to clear the cap gave a 122° bend. Refit at the elbow as well. The hand no longer jumps 295 mm at tick 193. Test the posed hand vertices against the crown and band at 261 ticks from either side and 83 on the inventory action. No sampled penetration in the last fit. This test excludes the visor and does not measure cloth self-contact.
- **Still open.** Inspect the second hand at the brim when the trousers come over, the cuff and the elbow on the return. Lapel movement is stiff. Loops in the sleeves and the swap to the worn costume still give the trick away at close range. The small creases are shading and surface relief on a coarse simulated cage. No full collision solve between layers.

[Council](../AGENTS.md#overnight-hyperrealism-council-loop) on in-game captures. Artwork and pose reviews omit sound and frame cost.

| Take | Graphics | Movement | Direction |
| --- | --- | --- | --- |
| Pass 104 | 2/3/4/2/5/—/3/2/—/2/2/4/—/2 | 3/4/4.5/3/4.5/3/2.5/2/—/2/3/4/—/2.5 | 2/2/3/2/4/—/1/—/—/1/2/2/—/1 |
| Trial 9 | 4/5/5/5/5/—/5/3/—/5/6/5/—/5 | 4/5/5/4.5/4.5/3/5/4/—/5/5.5/5/—/5 | — |
| Trials 11–12 | — | 4.5/5.5/5/5/4.5/3/5.5/4.5/—/5.5/6.5/5.5/—/5.5 | 4/4.5/4/4/4.5/—/4.5/3/—/4/6/5/—/4.5 |
| Trial 21 | 4/5/5/5/5/—/5/4/—/5/6/5/—/5 | 4.5/5.5/5/5/4.5/3/6/5/—/6/6.5/5.5/—/6 | 4.5/5/4.5/4.5/5/—/5.5/4/—/5/7/5.5/6/5.5 |

- **Next inspection.** T062 and T145 show a gap at the thumb on Fold. The handover still disappears behind the trousers momentarily at T117. At T260 the new grip keeps the palm out of the crown, but the light shirt fills the frame. Check the kit visor against the tunic at T062 and the sleeve swap at T225–234. The last review used M03 and included timing evidence for Direction only.
- **Frame cost.** DGX1 Firefox Low at 1536 × 864. Median of 21 repeated renders per hold, including a synchronous pixel read. At T034, 9 → 12 ms, 375 → 410 calls, 1.80 → 2.01 M triangles. T134 took 9 → 13 ms, T225 took 11 → 6 ms. Different gaze changes culling. Tracked texture allocations rose from 248 to 249 MiB. At 884 × 734 with touch in Chromium, T034 took 7 → 9.2 ms and T225 took 7.3 → 5.6 ms, 243 → 244 MiB. Test a physical phone separately.

### The Marine carries the folded boat • pass 106

- **Check the bearing points.** The two compression bands in the original tied the roll to itself. In the side view the whole load floated above the Marine. The new padding bears on the upper back and the hip. A separate sling crosses the left shoulder. The web comes off before the turn past the ear. Release the fitted geometry on replay and remeasure after changing suit or portrait mesh.
- **Construction.** Compare [L straps](https://hatchfive.wordpress.com/2020/06/25/37-pattern-l-straps/) and the [economy pack](https://hatchfive.wordpress.com/2022/09/13/economy-37-pattern-pack/) for where webbing takes a load. The [Higgsfield study](materials/sources/raft-brace.json) shows cotton tension and creases on folded rubber. This carrier is an interpretation. Shape the returns separately, compress the edges under the bands, leave a recess under the handle for the thumb and use the existing dinghy and fibre maps. The 1,901,614-byte reference stays in docs. Zero credits charged. Balance 975.33 before and after.
- **Counterexamples.** A rigid cushion stretched its weave down the sides. A second sling rode onto the neck, then caught the moving forearm when shifted outboard. One wide flat sling left its outer edge up to 15 mm above the idle shoulder. Use the slope across the shoulder and seat the end at a contact point. The outside reading fell to 3.6 mm in the same pose. During prone aim one edge can still stand clear, with the nearest part of the end up to 6.7 mm from the suit.
- **Scope.** M02 and M04 issue a folded boat. Also inspect the Marine with a recovered load in M03, M13 and M19 using isolated inventory fixtures. Compare the original roll, lower edge and grip at the bank and use tactical, over-shoulder and low side views. The first-person hand follows the same carrying loop. Carry, deployment and recovery retain the original commands and clock.
- **Measurements.** Across 658 sampled poses at each of two detail levels, the nearest pad samples were within 4.6 mm of the upper back and 6.1 mm of the hip. No body or harpoon hits in those sweeps or the 582 half-tick samples at launch and recovery. A first diagnostic compared one level's vertices with the other's indices. Use the active mesh for both. The median CPU pose cost on the two near rigs fell from 1.41–1.44 ms with generic normal rebuilding to 0.65–0.67 ms using surface tangents and shared triangle filtering. The base game did less work. M04 Low in DGX1 Chromium at 1536 × 864 took 15.0 → 15.9 ms across the three repeated shoulder holds. Texture estimate held at 316 MiB. The locked side detail at T027 adds two calls and about 27,300 submitted triangles. Time includes a blocking pixel read.
- **Still open.** The pad is stiff in profile. In M04 fir branches screen the natural camera. Keep that view in the evidence. At M03 T072 the Marine rises with little visible hand or knee support. Return to this during the ground contact audit.

[Council](../AGENTS.md#overnight-hyperrealism-council-loop) on M13, M03 and M02/M04 respectively. Movement and Direction assessed the single sling before the final tilt adjustment. Graphics also saw the corrected M04 strap. Only Direction assessed frame cost. A dash marks missing evidence.

| Take | Graphics | Movement | Direction |
| --- | --- | --- | --- |
| Pass 105 | 3/4/5/3/5/4/—/2/—/3/6/5/—/4 | 3.5/4.5/5/3.5/5/4/3/2/—/3/5/4.5/—/3.5 | 3/4/4/3/4/4/—/2/—/2/4/3/—/3 |
| Single sling | 5/6/5/6/5/4/—/5/—/5/6/6/—/6 | 4.5/5.5/5/5.5/5/4/4.5/5/—/5/5/5.5/—/5 | 4.5/5/4/5.5/4/4/—/4.5/—/4.5/4/5/5.5/5 |

### The Paris escape launch • pass 107

- **M15.** At 53f54464 the Paris hull swap hid every ready rider in the escape. The steering position looked straight into a plywood box. The new build attaches the people to the visible boat. It keeps the old hull for collision checks. The carved river and the simulation have different elevations. Start the boarding animation on the actor's visible step or riverbed. The Spy previously sprang 3.22 m into the air.
- **Model.** Compare [Vigie](https://www.amerami.org/vigie/), [a canvas ring](https://victoriancollections.net.au/items/5216087619403a17c4ba1a66) and two design studies of the [exterior](materials/sources/launch.json) and [helm](materials/sources/launch-helm.json). Higgsfield charged 0 credits, 975.33 before and after. The new model follows the existing hull lines. Shared Paris paint, timber, canvas and metal cover the riveted sides, bitumen seams, deck fittings, rope fenders and benches. The instrument faces use one 384 px dial sheet. The exhaust leaves the transom and the screw wash now stays in the water through a turn.
- **Rejections.** The first open hull put the Marine through the roof. His right hand missed the rim by 12 cm. Lower the cabin sole, stool and shaft, solve two elbows and curl the fingers around the moving wheel. Later trials caught the Green Beret on a fender and the Spy's boot on a rung. Give the approach another 21 cm. In the full route, all 1,127 ready rider observations are visible at the scene graph level. One observation preceded mesh readiness. Test 797 individual boarding poses against the settled crew and the boat. No triangle crossing span over 2 mm in that sample. Also check five passengers in each of five seats. These are separate checks, not exhaustive simultaneous boarding.
- **Evidence.** Local `~/placement-audit-screenshots/helm107/`. Compare T35688, T36391, T36882 and T39146–39402. DGX1 Low, 44 matched cameras on each of Chromium, Firefox and a touch viewport. The latter uses desktop hardware. The helm views test the sightline. Entering a boat does not yet select this camera. Keep the view that caught the scalp and the generic crouch over the rail in the review.
- **Cost.** At the deck in Chromium, 4,723 → 4,736 calls, 8.71 → 9.13 M triangles and 643 → 641 MiB estimated texture storage including screen buffers. Median of eight warmed renders with pixel readback at 1536 × 864, 39.95 → 41.95 ms. Firefox 60 → 61.5 ms. Chromium at 884 × 734, 37.20 → 37.25 ms. The crew still costs too much at tactical range. Inspect hull contact at the bow in motion. The red band is too prominent in the still arch shots. Strengthen the hand plant on the ladder and vary the passengers' weight on turns.

[Council](../AGENTS.md#overnight-hyperrealism-council-loop). Graphics and Direction saw the refit before the final boarding and finger changes. Movement checked the final landing. Missing evidence uses a dash.

| Take | Graphics | Movement | Direction |
| --- | --- | --- | --- |
| Pass 106 | 3/3/5/2/6/3/—/—/—/2/4/4/3/3 | 3.5/4/5/3.5/5.5/3/1/2/—/2/4/4.5/4/3 | 3/3/4/2/5/3/—/2/—/2/4/3/3/3 |
| Refit | 5/6/5/6/6/6/3/3/—/5/6/7/—/6 | 5/6/5.5/5.5/6/5.5/5/4.5/—/6/7/6/—/6 | 5/6/5/5.5/5/5/4/4/—/5/6/6/3/6 |

### Taking hold after a standing fall • pass 108

A standing fall in M00 exposed a different failure from the face-down roll in pass 98. The arm came to rest behind the head, in the space where the helper planted his lead foot. With the camera beside the hangar, the right elbow and left ankle centres were just 46.5 mm apart at frame 32. At the same tick they now have 617.3 mm of separation. The previous handoff could also move a wrist half a metre in one frame.

- **Reference.** Compare [casualty recovery training](https://www.dvidshub.net/image/10158305/soldiers-demonstrate-casualty-recovery-techniques), the [grip](materials/sources/field-drag93.json) and the [turn](materials/sources/roll98.json). Reused both Higgsfield studies, 0 new credits.
- **Decision.** Reject a trial that slid the landed body aside. Keep the physics placement and carry the arm angles from the fall into the first resting pose. Step out of the path of the shoulders where the surface and clearance allow. Take up the distance in two steps. Seek support on the actual limbs, open the trigger hand, leave room for the cap peak, and give a shovel or mess tin more elbow room. Test the close start separately. The original prone roll keeps its own timing.
- **Handoff.** The unmodified front knife test rejected the first version. The guard's right wrist moved 59 mm in a frame after moving 30 mm. Start easing when the attacker pushes him away and let the elbows open over 685 ms. The wrist moves 44 mm at release. Maximum movement across the tracked joints through the fall drops from 136 to 100 mm per tick against the uncorrected death clip. See `graphics-proof/pickup/withdrawal.jpg`.
- **Screen.** Local `graphics-proof/shadow-six-108-pickup.html` links the 15.13 s comparison in `zoom-clips/shadow-six-108-pickup.mp4`. Both sides show every 60 Hz tick at half speed. 1,418 paired frames with identical camera matrices, initial placement and orders across 13 sequences, including diagnostic angles. A wide M11 camera hit rock. Inspect the knee and overhead views there. See `graphics-proof/pickup/{boot,contacts,front,settle,later,reaching}.jpg` and `comparison.csv`. The browser verified 70 distinct character GLBs, 29,277,726 bytes. No model download added.
- **Method.** Skinned triangle tests for arm crossings against the other person and selected parts of the wearer's body and gear. Include the lead boot, bent knee, cuffs and packs, plus helmet checks. Each row counts a pose once if any tested patches cross. The broader checks overlap. These are staged runs on the real rigs. No guarantee about every wall, arbitrary pose or frame between ticks.

| Sample on DGX1 | Poses | 9b35704e flagged | Revised flagged |
| --- | ---: | ---: | ---: |
| 99 guard outfits × Beret and Spy, 225° | 6,138 | 500 | 0 |
| Beret in 5° increments, ticks 8–84 | 5,544 | 1,256 | 0 |
| From fall through pickup on 13 approaches | 1,131 | 258 | 0 |
| All six carriers at 24 bearings | 11,232 | — | 0 |
| Beret and Spy starting at 83 cm | 3,696 | — | 0 |
| Six carriers, two outfits, moving tow and release | 2,472 | — | 0 |

Low, same knee camera, median warmed render with pixel readback at tick 32. The additional work is temporary skin sampling under the palms. At tick 112 across the M00 Chromium cameras, 9.1 → 9.2 ms. E05 uses the Fold layout on DGX1. Physical phone timing remains open.

| Setup | ms before → after | Calls | Triangles | Texture estimate |
| --- | --- | ---: | ---: | ---: |
| M00 Chromium | 10.2 → 12.6 | 295 | 1.23 M | 174 MiB |
| M00 Firefox | 14 → 17 | 296 | 1.23 M | 174 MiB |
| M11 slope Chromium | 7.9 → 8.4 | 109 | 1.32 M | 269 MiB |
| E05 Fold layout | 7.6 → 7.8 | 131 | 1.13 M | 244 MiB |

[Council](../AGENTS.md#overnight-hyperrealism-council-loop). Movement reviewed the stance before the final finger change. Graphics and Direction reviewed the final evidence. The guard still turns too freely during the hand transfer. Improve the pressure at the fingertips and the pull on the cloth, and reduce the two skin queries. Dashes mark missing evidence.

| Take | Graphics | Movement | Direction |
| --- | --- | --- | --- |
| Control | — | 3.5/4.5/4.5/4.5/4/—/2.5/2/—/2.5/4/4.5/—/3 | — |
| Pickup | 4/5/5/5/4/3/5/4/—/5/7/5/7/5 | 3.5/4.5/4.5/4.5/4/—/5/4.5/—/4.5/5.5/4.5/—/4.5 | 4/5/4/4/4/—/5/5/—/5/6/5/5/5 |

### Hand-laid defences • pass 109

**Improved.** M00, M01, M03–04, M07–11, M13–21, E02, E05 and E07. The 31 mission definitions contain 46 straight positions and 24 curved ones. All 4,483 gameplay instances and their original bounds stay put. The same cut dresses the M02 gun decks, M10 trenches and E08 gun platform. Paris has additional checkpoints built out of boxes. Imported fortifications, range blocks, castle props, freight and loose sacks remain separate work.

1. Study the broad, flattened contact in [IWM H 1584](https://commons.wikimedia.org/wiki/File:Troops_from_the_Grenadier_Guards_constructing_sandbag_defences_around_government_buildings_in_Birdcage_Walk,_London,_May_1940._H1584.jpg). Compare the control at ground level, where sky shows through each course. Save two new Higgsfield studies with their prompts under `docs/materials/sources/field-*`. Balance 975.33 before and after.
2. Mark the seams along each course first. Vary the cut between those seams, turn the sacks, compress the bottom rows and let the fill bulge against the next bag. A shared uneven surface supports each course. Curve it around the gun crew.
3. Roll the mouth into the end and sew in the twine. The first design leaked at the corners. Two later attempts left raised piping and pointed flaps. See `bearing.jpg` and `knot.jpg`.
4. Follow the cloth around the shoulder with a separate turn under the seam. The 22 mm checker, mesh and channel views in `cloth.jpg` expose residual stretching at the cinch.
5. Derive base colour, linear tangent normals and a packed occlusion, roughness and metalness map from the same 22 cm weave. Three shared 512 px WebPs total 407,004 bytes. Damp creases lose the dry fibre sheen. Snow and dust settle only on exposed crowns.
6. Compare the actual silhouettes against magenta at 1536 × 864. One central view per wall and three sectors per ring, trimmed inside the ends, base and top. Control 10,138,478 clear pixels in 118 views (6.47%). Revised 0 across all three meshes (354 views). Oblique rays and trench bends still need separate checks.
7. Close folds flatten before the index range changes. At projected scales 0.84 and 0.22, switching mesh at a fixed camera changed mean channel values by 0.066 and 0.121 out of 255. Each band leaves at 80% and enters at 96.5% of the threshold. Colour and GTAO share the cut. Shadows take the coarse outline. Avoid an extra draw per pile.
8. Compare the approach to the wall, the gun pit and the desert bank in `graphics-proof/shadow-six-109-earthworks.html`. See `earthworks/survey.csv` for stations and `measures-after.csv` for timings. The black stains still repeat on some faces and snow needs to bank against the foot. The compacted ends can look square on the M00 approach. Keep this open.

DGX1 warmed frame and pixel readback. Each side is the median of 19 renders on Low or 29 on Medium and High. FPS is the reciprocal estimate. Physical phone timing remains open.

| View | ms | FPS | Draws | Triangles | Est. MiB |
| --- | --- | --- | ---: | --- | --- |
| M00 tactical, Chromium Low | 6.0 → 6.2 | 167 → 161 | 191 | 791,863 → 799,703 | 169 → 171 |
| M00 shoulder height, Chromium High | 11.7 → 9.9 | 85 → 101 | 356 | 2,677,839 → 2,758,619 | 296 → 297 |
| M01 tactical, Chromium Low | 6.3 → 7.5 | 159 → 133 | 149 | 558,095 → 569,855 | 211 → 212 |
| M01 shoulder height, Chromium Low | 8.4 → 7.7 | 119 → 130 | 368 | 1,124,049 → 1,366,389 | 212 → 213 |
| M01 shoulder height, Firefox Low | 10 → 11 | 100 → 91 | 368 | 1,124,049 → 1,366,389 | 212 → 213 |
| M01 shoulder height, Chromium Medium | 10 → 9.8 | 100 → 102 | 403 | 1,284,189 → 1,526,529 | 312 → 312 |
| M03 tactical, Chromium Fold layout | 7.7 → 7.7 | 130 → 130 | 144 | 882,997 → 931,717 | 239 → 241 |
| M03 fence approach, Chromium Fold layout | 13.1 → 14 | 76 → 71 | 618 | 2,510,788 → 2,559,508 | 239 → 241 |

[Council](../AGENTS.md#overnight-hyperrealism-council-loop). Static support only for physics. Dashes indicate missing evidence. Watch tactical cost and check firing clearance independently from the idle silhouette.

| Take | Graphics | Movement | Direction |
| --- | --- | --- | --- |
| Control | 2/2/4/2/5/2/—/2/—/2/4/3/—/2 | 3/4/4.5/3/5/4/—/2/—/3/4.5/4/—/3 | 2/3/4/2/4/3/—/2/—/2/4/2/—/2 |
| Fitted | 5/6/5/6/6/5/—/6/—/6/8/6/7/6 | 5.5/6.5/5/6/6/4/—/6/—/6/6/6/6/6 | 5.5/6/5/6/5.5/5/—/6/—/5.5/6/6/6/6 |

### Paris street defences • pass 110

**Improved.** M15 has its own construction route, independent of the 70 field positions above. The new layout covers ten street barriers with two returns and two steel obstacles apiece, headquarters, the parvis and eight smaller posts. The rendering changes leave the collision table, interaction targets and solutions in place.

1. Compare the original ochre blocks at avenue level, beside the cart and through the Spy’s eyes. The back of the headquarters stack hung about 17 cm above its bed. At the garden, the centre of a tree passed through the cases.
2. Use [the sack profile](materials/sources/field-earthworks.json), [jute](materials/sources/field-jute.json), [barrier fittings](materials/sources/steel-perimeter.json) and [worn steel](materials/sources/steel.json) from the Higgsfield library. Existing jute maps total 407,004 bytes. The shared [steel and oxide set](materials/picket_iron.py) totals 94,286 bytes. No new art download or generation. This pass spent 0 credits.
3. Lay 450 sacks in 19 spatial groups. Stagger the joints around a bend. Lower courses carry more width. Skew the short pairs at each foot independently of the continuous four-course returns. Pressure shading crosses the visible inlay. The cloth and iron respond to daylight on the street.
4. Give each lifting arm two steel cheeks and an axle. Use rolled I-sections, paired plates and bolt heads for the obstacles. Replace the stretched crossing marks underfoot with domed studs on the carriageway. A shaft can no longer end above its own foot.
5. Reject the first Iéna placement. The height query picked up the stone pier and left a 90 mm gap. Seat the base on the gravel slab at 72 mm with the contact shading above the translucent inlay at 88 mm. Recheck the square, market and monument against the solid stone behind the image layer.
6. Check 1,339 vertices per sack using WebGL transform feedback. All 123 ground bags reach the opaque surface. All 327 upper sacks meet the layer below at sampled vertices within 26 mm horizontally. The largest local overlaps are 40 mm at the base and 32 mm at a compressed joint. No edges crossed the steel obstacle triangles. The contact test cannot detect every pinhole.
7. Reject a plate overhanging the Champs-Élysées curb by 134 mm and another straddling a 178 mm step on the Tuileries approach. Move the feet off the kerbs, mitre the lower ends and seat the plates independently. The sampled rim points of all 60 plates now bed into the pavement by 1–12 mm.
8. Revisit the same viewpoints through tactical, shoulder, first person, an eye pan and the two steps out. The first-person pan used staged starting positions in clear cells. DGX1 Chromium Low took 26.82 s to reach the map in the fixed-camera control and 26.14 s in the revision. Firefox Low took 29.44 s and 29.53 s. These are individual loads with warmup enabled. All 569 view pairs matched camera transforms. Response lengths matched 1,968 unique assets (207,981,604 bytes across four maps). The 156 timed pairs had a median change of +0.20 ms, 25 fewer calls, 104,258 more triangles and 1 MiB less estimated texture memory.

| Paris · DGX1 | Angles | ms | FPS* | Draws | M triangles | Est. MiB |
| --- | ---: | --- | --- | --- | --- | --- |
| Low, fixed | 56 | 19.35 → 18.85 | 51.7 → 53.1 | 902.5 → 895.5 | 2.88 → 3.00 | 650.5 → 650 |
| Low, zoom stops | 12 | 24.10 → 25.10 | 41.5 → 39.8 | 1,491 → 1,477 | 3.94 → 4.03 | 595 → 594 |
| Firefox Low | 20 | 28.50 → 29.00 | 35.1 → 34.5 | 997.5 → 968 | 3.30 → 3.39 | 649 → 648 |
| Fold layout | 20 | 16.70 → 19.45 | 59.9 → 51.4 | 660 → 647 | 2.67 → 2.75 | 597 → 596 |
| Fold, reverse order | 20 | 16.85 → 17.50 | 59.3 → 57.1 | 660 → 647 | 2.67 → 2.75 | 597 → 596 |
| Medium | 8 | 21.55 → 21.90 | 46.4 → 45.7 | 693.5 → 668.5 | 2.45 → 2.52 | 673 → 672 |
| High | 8 | 26.95 → 25.25 | 37.1 → 39.6 | 1,086.5 → 1,048.5 | 3.56 → 3.70 | 720 |

\* Estimated throughput is the reciprocal of the median render time. Each angle uses the median of timed frames with a synchronous pixel read. Draws, triangles and estimated texture memory are medians over those angles. The 884 × 734 Fold layout ran on DGX1. Physical phone performance remains unmeasured. Both Fold comparisons were slower. A separate test interleaved the revision with one component hidden at a time on each frame. Across the same 20 angles omitting the 614 studs (one draw, 49,120 triangles) changed the paired median by +0.025 ms. Omitting the steel saved 0.05 ms and the canvas saved 0.10 ms. Those small individual differences do not account for the full spread between runs. The cart and close street views remain expensive.

Council, in guide order. A dash denotes unobserved evidence. Readability is the basis of the gameplay scores.

| Stage | Graphics | Movement | Direction |
| --- | --- | --- | --- |
| Control | 2/3/4/2/5/—/—/2/—/3/5/4/4/3 | 3/4/5/2/5/—/—/2/—/3/4/4/4/3 | 2/3/4/2/4/—/—/2/—/2/4/2/3/2 |
| Curb rejected | 5/6/5/6/6/—/—/5/—/6/7/6/4/6 | 5.5/6/5.5/6/6/—/—/6.5/—/6/5.5/6/4/6 | 5/6/5/6/5/—/—/5/—/5/5/6/3/5 |
| Seated | 5/6/5/6/6/—/—/6/—/6/7/6/4/6 | 5.5/6/5.5/6/6/—/5.5/7/—/6/6/6/4.5/6 | 5/6/5/6/5/—/—/6/—/5/5/6/3/5 |

**Open.** Stains and some dark seam tones repeat. A few top sacks look overfilled. The barrier has no weld bead. Both recordings show the pistol appearing through the middle of the pan. Cart planks, wheel rims, road covers and the turf boundary at the monument still look synthetic. Several fixed inspection angles enter the cart or the stone wall. A probe inside the old Louvre obstacle sees only its brown surface. Keep these alongside the usable reverse views. See local `graphics-proof/checkpoint/` for the camera log, `shoes.jpg`, `reference.jpg` and the before and after folders. The control rotation includes M01, M02 and M08.

**Remaining routes in the inventory**

| Class | What to check next |
| --- | --- |
| Bags and bales | Castle range, occupation positions and church, E02 deck and landings, medina carts, covered stores, salt, dock cargo and imported fortifications. |
| Weapons and transport | M08 and M10 grade, Marine raft fold, explosion trails and smoke, then back-carried harpoon. Compare transition frames and the close hand view. |
| First person | M05 and E07 cable cabins, M03, E05 and M11 interiors, vehicle seats, boarding, landing, uniforms, drags, ladders, controls, weapons and kit. |
| Net fences | Check the [setting inventory](materials/fence-settings.tsv), mesh, ties, outriggers, gates, field wire, pens and camouflage. Retain the timber used by civilian sites. |
| Munitions | Extend the [freight review](materials/freight.md) beyond closed cases to the gun pits, belt boxes, supply drops, gun platforms, vehicle stowage and open cases. The M02 platform, M21 towed gun and imported 88 mm positions need clearance checks. |

### Valhalla gun posts • pass 111

**Improved.** The 70 campaign positions use the shared renderer. M21 also drew separate blocks along the curtain wall, in two belfry openings, across the practice range and at the repair pile. Those were independent of the field positions. The gate gun needed its own rest on the existing wall.

1. Compare the two curves, the crossing under the barrel and the foot of the targets. [IWM H 1588](https://commons.wikimedia.org/wiki/File:Troops_from_the_Grenadier_Guards_constructing_sandbag_defences_around_government_buildings_on_the_corner_of_Horse_Guards_Road%2C_Great_George_Street_and_Birdcage_Walk%2C_London%2C_May_1940._H1588.jpg) shows why both long sides and short ends interrupt the courses. Compare with the Higgsfield [sack study](materials/sources/field-earthworks.json), [canvas](materials/sources/field-jute.json) and [steel](materials/sources/steel.json). Reuse all three. No new image assets. This work spent 0 credits.
2. Turn two arcs of 32 bags to face their respective guards. Seat four on ledges rather than driving a stack through the wooden louvres. Lay 62 across the slope, 26 beside the five target uprights and 13 around the barrow. Give the feet their actual contact heights. Form the vent holes through the steel sleeve. Add hardware to four belt boxes. The broader ammunition inventory remains open.
3. Widen the lower courses and stagger the closure. Displace cloth in shared local coordinates so ties bend at the surface and shadows follow their shape. Let the weave and roughness break up the highlight along a seam. Keep the occupation dressing’s random sequence stable.
4. Reject the black receiver, checked grain, open corner and striped spade. Refit the supports, map grain along the boards and give the metal its own response. Carry the handle into the spade socket. Seat the pressed pan over a wheel and two shoes.
5. Read back 1,339 displaced vertices per bag on the GPU. Of the 169 new bags, 107 bear directly on the ground, slope, deck or shelf. The other 62 settle 9.2–13.8 mm into cloth at their nearest points. The gate feet seat 10.6 and 10.8 mm into the loaded surface. These samples show support, not a proof against all local pinholes.
6. The first navigation comparison caught two changes in the order of recorded cells despite equal sets. Restore material traversal order for the original gameplay geometry. The next comparison found a separate 54 mm increase in the rifle-clearance height above the shovel. Fit the new Y grip below the former upper edge. Compare both the ordered stamps and the exact height in the unit fixture and the complete browser snapshot. Use the original solutions, collision and fields of view.
7. Compare 77 fixed Low angles on DGX1 in the finish trial. Median readback stayed at 12.2 ms (82 FPS equivalent), with a paired change of −0.1 ms, +6 calls, +97,872 triangles and +3 MiB estimated texture storage. The range view from (127, 88) rose from 15.1 to 19.1 ms in that run. Retain it for a reverse-order repeat. After the stamp fix and before shortening the handle, Firefox measured 14.0 ms in both builds at 36 matched angles, +4 calls, +90,003 triangles and +2 MiB paired. These are warm frame timings, including a readback, on the DGX.
8. Check the approach, shoulder and eye, turn and exit, Fold layout and both higher presets. Keep before, rejected, corrected and extra control views of M01 and E05. Local evidence in `graphics-proof/hill-posts/` includes `sills.jpg`, `pressure.jpg`, `repairs.jpg`, `after/sensor/m21/bearings.csv`, `times111.csv` and the run’s camera log. A compact viewport cannot establish performance on a phone.

Scores follow the fourteen categories in AGENTS.md. Dashes mark missing observations. Reviewers saw the captured frames and timings, not new audio.

| Render | Graphics | Movement | Direction |
| --- | --- | --- | --- |
| Before | 2/3/3/2/5/—/—/1/—/2/4/3/6/2 | 3/4/4/3/4.5/2.5/—/2.5/—/3/4/4/6/3 | 2/3/3/2/3/2/—/2/—/2/4/2/5/2 |
| First trial | 4/5/3/4/5/—/—/5/—/5/6/5/—/5 | 4.5/5.5/4/5.5/5.5/3/—/5/—/5/5.5/5/—/5 | 5/6/4/6/5/—/—/5/—/5/5/5/—/5 |
| Support revision | 5/6/5/6/6/—/—/6/—/6/7/6/6/6 | 5/6/4/6/6/3/—/6/—/5.5/5.5/5.5/6/5.5 | 5/6/5/6/6/—/—/6/—/5/5/6/5/6 |
| Finish | 5/6/5/6/6/—/—/6/—/6/7/6/6/6 | 5/6/4/6/6/3/—/6.5/—/5.5/5.5/5.5/—/5.5 | 5/6/5/7/6/—/—/6/—/5/5/6/5/6 |

**Open.** The frost changes abruptly at the bank hip near (126.73, 72.2). Some soil shows where the returns meet. The heap has a soft but overly plain outline. The barrel recess in the belfry is sparse and the shaded receiver is still dark. Some low seams pinch. Audit the castle glazing, slits and surrounds next and retain the blocked probes for comparison. The remaining cargo review includes the E02 gunner’s buried boots and unsupported boxes.

### Valhalla windows • pass 112

**Improved, review still open.** M21 had dark rectangles set over solid walls. Mouldings crossed the openings, church panes read as spotted boards and the south gate gallery opened to the sky beneath its eaves. Scope includes the keep, hall, bailey, chapel, church, gatehouses, turrets, towers, curtains and the three small south dormers.

1. Compare the [conservation photographs](https://historicengland.org.uk/images-books/publications/glass-glazing-conservation/glass-marketing-spreads/#page=6) and [Canterbury leading and saddle bars](https://commons.wikimedia.org/wiki/File%3ACanterbury_Cathedral_012_window_showing_leading_and_support.JPG). Study the sockets, reveal depth, varied transparencies and contact under the sill. Higgsfield supplied [paired lights](materials/sources/valhalla-bifora.json), [barred lights](materials/sources/ferrous-lights.json) and [four room studies](materials/sources/fort-rooms.json). Three jobs cost 0 credits in total, balance 975.33 before and after.
2. Map 419 old sites. Keep 380 single openings, split 19 sites into two lights apiece and leave 20 stone joints solid. Those joints fall inside adjoining masonry at cw_sw (3), cw_s (6), cw_e1 (6) and cw_e2 (5). Fit 152 glazed openings, 239 loops and 27 louvres. Shift gh_sw-light0 from (54.05, 109.06) to (55.27, 109.39) on the pier. Keep its old view as well as the new inspection point.
3. Cut through visible courses and infill together. Interpolate tone and texture coordinates at cut edges. Use local dimensions for lead spacing, dressed stones, recessed sills, shaped heads, radial tracery, strap hinges and grilles. Keep the backs closed. Leave the gameplay wall, cover, original stamp order and damage rules intact.
4. Reject the flat first surround and the excessively dark second surface. Let deposits gather where runoff dries, suppress the metallic response under iron oxide and preserve rough faces under the polished wear. Three-quarter views exposed a ring of stone through the tower and blocked sight openings. Recut the returns and move the adjacent trim.
5. Use the sky probe for grazing reflections, distinct slopes and dirt roughness per pane, recessed rooms with refracted parallax at lower angles, blue and amber in the church border. Fade the leading towards its coverage as the grid shrinks on screen. One 768² [room atlas](materials/fort_rooms.py) adds 215,562 bytes. Reuse the quay mineral, glass normal and packed surface maps. The interiors are four optical samples. The mission has no walkable rooms behind those windows. The Spy’s covered view looks out of the playable gate tunnel. Do not infer through-glass traversal or sight.
6. Reject the daylight over the gate. The visible gap spanned 490 of 490 sampled pixels from the Spy’s eye. A closed, turned eave now seats both straight returns and the curve, with zero sky in the same strip. Replace the hanging blocks with linked chain. Probe each opening on a 13 × 11 grid. The 59,774 local samples show no missing back or original wall in front. These probes cover the insert and wall, with separate player checks for obstructions, including the padded gun rest below the louvres.
7. Compare 96 fixed Low Chromium views on DGX1. Median 11.2 → 10.9 ms, 458.5 → 477.5 calls, 2.04 → 2.20 M triangles, 316 → 317 MiB of texture allocations. Across 64 Firefox Low pairs, 17 → 16 ms and 315 → 316 MiB. On 27 timed player views in Chromium, 10.1 → 10.3 ms with a paired median change of −0.1 ms. Small differences can come from run variance. These are warm frames with readback. Fold is a viewport on the same GPU.
8. Review the exterior survey, player approach and turn, exposed and concealed posts, higher graphics presets and a local destruction preview. Retain the rejected stages, including the poor wing stair camera aimed at boots, and add the view from the terrace. Local series in `graphics-proof/valhalla-lights/` with `openings.csv`, `gate-test.jpg`, `after-three.jpg`, `refused.jpg`, `times112.csv` and the gallery next to the folder. Inspect the linked motion pairs at the slow turn.

Scores follow the fourteen AGENTS.md categories. Dashes mean the capture did not support a score. The reviewers judged windows and their setting, without audio.

| Render | Graphics | Movement | Direction |
| --- | --- | --- | --- |
| Control | 2/3/3/2/4/—/—/—/—/2/—/3/—/2 | 3/4/4/3/4.5/3/—/3/—/3.5/4.5/4/6/3.5 | 3/4/4/3/5/4/—/—/—/3/—/4/5/3 |
| Trial one | 5/6/5/4/6/—/—/—/—/5/—/6/—/6 | 4.5/5.5/4.5/4.5/6/3/—/5/—/5/5.5/5.5/—/5 | 5/6/5/5/6/4/—/—/—/5/—/5/4/5 |
| Before gate repair | 6/7/6/6/7/—/—/—/—/6/—/7/—/7 | 5/6/5/5.5/6.5/4/5/6/—/5.5/6.5/6/6/5.5 | 6/6/5/6/6/4/—/—/—/6/—/6/5/6 |
| Seated roof | 6/7/6/6/7/—/—/—/—/7/—/7/7/7 | 5/6/5/5.5/6.5/4/5/6.5/—/6/6.5/6/6/6 | 6/6/5/6/6/4/—/—/—/6/—/6/5/6 |

**Open.** The cottage fittings disappear in deep shade. Mottling and room interiors repeat. Faint edges can move on the thin iron. The old sight camera for the southwest gate is still obstructed, so compare its relocated view too. The adjacent church belfry roof and the keep parapet show pre-existing sky gaps from below. Review those joins separately. No invented night lighting, frost or broken panes in this daylight scene. E05, the fortified E01 farm and the M06 headquarters remain separate controls. The cargo, fence and ammunition inventories remain open.

### Valhalla after the blast • pass 113

**Improved, review still open.** M21, Operation Valhalla. Approach the keep from the courtyard and look up. The gallery has to support the climb to the turret both before and after the HQ falls. The guardhouse can fall first, last or alone. The bell tower and the gallery above the south wall were leaking sky behind their windows.

1. Start from the [broken tower in Heidelberg](https://commons.wikimedia.org/wiki/File:2013.10.01.113013_Blasted_Tower_Castle_Heidelberg.jpg) and the [Higgsfield study](materials/sources/hall-breach.json). Trace where the facing stops, the exposed core, the surviving haunch and the ends of the joists. One job, 0 credits. Balance 975.33 before and after. The 2,108,709-byte study stays in the source folder. No extra runtime image.
2. Compare the intact and damaged states at the same positions. The old blast left a usable ladder with an invisible landing. Wall patches, wires, fittings and hanging cloth survived when the masonry behind them vanished. Record support when building each batch and remove only the orphaned ranges. A telephone span disappears if it loses either endpoint. Test both orders and repeated callbacks.
3. Keep the playable heights and the four window positions in the gallery. Cut arched openings through the metre of surviving ashlar. Return the reveals into the room and put a sill under each. Ground the joists in the broken walls and rubble. Scatter stone on the actual mound triangles, keeping the walk clear. Inspect both ends of all 15 timbers with local rays. These probes check the bearing points. They cannot validate motion.
4. Repair the church soffits from below, set the clock hands and rim out from the dial, support the turret on doubled stonework and fit the corner blocks. Use the same normal and roughness detail, atmospheric light and stone scale as the existing fort. No extra fog or blur. Check the return joint in profile. An early tower revision crossed its coping in a narrow band. End the masonry below the lip.
5. Carry the route through both ladders after demolition. A trial measured the drum under a projecting parapet. The top transfer entered the stone. Require agreement across the width of the upper face and measure its actual overhang. Move the slit clear of the climb. Check the underside and rim with rays around the crown. Reject the earlier climb in `recovery.jpg`.
6. Inspect both sides of the windows under direct sun. Isolate the bright vertical lines with colour, normals, sun off and a two-sided shadow control. Only the exposed rubble and the gallery's dressed wall need to cast from both sides. The right return was missed in the first trial. At x 25.51, z 61 the median peak over 428 scan lines fell from 78 to 48 on an eight-bit scale. The sun-off control also read 48. The 32 courtyard pairs added no draws or triangles against the first shadow repair.
7. Check the Green Beret on the real links after a staged explosion, with opponent decisions suspended for this route only. Match the two movement orders across 582 steps at 30 Hz. Check the Spy in the tactical, shoulder and eye views, plus the low-angle inspection cameras. Several inspection positions are inside closed rooms. They grant no new player access. Retain the intact occlusions and unsuccessful trials in `graphics-proof/keep-loss/`.
8. Measure elapsed GPU queries separately from whole-frame readbacks. In a separate intact-scene run, alternate the control and the repair six times at each of ten cameras with 22 measured frames per visit. Median of camera medians went from 10.60 to 10.73 ms including readback and from 1.74 to 1.69 ms on the GPU. The church-wide and shoulder samples varied substantially. The clock cost 0.32 ms more GPU time on that run. See `alternating.csv` and `times113.csv` for all results, including the slower shots. Use frame times as diagnostic measurements on DGX1. Phone measurements remain open.

Scores in AGENTS.md order. Dashes mark unobserved criteria. The movement reviewer caught the right-hand light leak at the pier. Graphics rechecked the corrected pier separately and retained the same grades.

| Render | Graphics | Movement | Direction |
| --- | --- | --- | --- |
| Control | 2/3/4/3/3/4/2/1/—/2/—/3/—/2 | 2.5/4/4/4/3/3/2/1/—/2/—/4/—/2 | 3/3/4/4/4/3/2/1/—/2/—/3/—/2 |
| Stone trial | 5/6/5/5/6/5/—/5/—/5/—/6/—/6 | 5/6/5.5/5/6/5.5/—/5.5/—/5.5/6/6/—/5.5 | 4/5/5/5/5/4/—/4/—/5/5/5/—/5 |
| Supported route | 6/7/6/6/7/5/3/5/—/6/7/7/7/7 | 5/6.5/5.5/5.5/6.5/5.5/4/5.5/—/5.5/7/6.5/6/6.5 | 5/6/6/5/6/4/4/4/—/5/6/6/6/6 |
| Braced mantle | 5/6/6/5/7/6/6/6/—/5/7/6/6/6 | 5/6/6/5.5/6.5/5.5/6/6/—/6/7/6.5/5/6 | 5/6/5/5/6/4/6/5/—/5/6/6/5/6 |

**Movement review.** The hands released the ladder before the boots took weight, especially at steps 238–252 and 517–544. Hold a real rail top through the knee transfer. Stagger the feet, limit the spread and turn the elbow with the palm. The first press still threw the wrist forward at release. In the side view the worst right-hand steps fell from 328 to 217 mm and 315 to 202 mm per recorded 1/30 s, with 27 and 29 supported samples retained. All three reviewers kept the later arm swing. Recovery is still brisk, the fingers curl early, and masonry obscures the last part of the landing. Compare `grasp/side` with `reach/side` at 264–268. A selection ring can still rise up to 13.66 m through the player here. Inspect `ring-after.jpg` before the next repair.

**Open.** The rubble is a fixed damage state. Large heaps can read as continuous mounds, the timbers end squarely and the guardhouse flame can look flat. A repeated stone band is still visible under the walk. The gate interior and church are daylight scenes. Further reviews cover E05, the E01 farm and the M06 headquarters.

#### Other crossings on the same rig

The full ladder and natural-climb checks exposed older failures. Reproduce them on 5b180886 before changing the rig. Use the same commands and positions at 60 simulation ticks/s. A crossing may now spend longer in the pull and less time walking over the lip. Match ticks and cameras, leave the offset visible and check the actual arrival separately. The tests isolate the player, remove opponents and vehicles and lower the camp ladder to exercise it in both directions. The full solution checks run with the original layouts and opponents.

- **M02, A Quiet Blow-Up.** A single ray went through the notch between two high stakes. The upper leg had 2 mm for a 40 mm test radius. Measure the depth of the bearing on both sides. Return the three loaded wires around brackets fastened to real stakes on either side of each crossing. Preserve the continuous fence below. On a bare log find each palm separately. On the ladder use the two rails. Track actual knuckles and both elbows, including the first step away on descent. The visual release into the walk lasts eight ticks longer on the raised-wall ladder. Commands do not wait for the pose. Review both routes and all six commandos under `transfer/{old,turn}/`. In the initial trial, opening the wire alone did nothing to support the hips. See `palisade-iterations.jpg`. On 14 legs the command and arrival ticks match the control. Sampling every 47th vertex near the top of the palisade gave 456,552 samples before and 485,007 after. The nearest sampled vertex to a live wire moved from 0.9 mm away to 242 mm, and the nearest to a bracket from 1.6 mm to 255 mm. These minima apply to the sampled region only.
- **M01, Baptism of Fire.** Sample the width of the fingers over the wall. Downward hand intrusion fell from 51 to 17 mm. A redraw at zero elapsed time could skip the turn limit and show an instant 143° reversal. Peak turn was 9° on the matched rerun. Keep the existing knee direction on repeated redraws.
- **M08, Pyrotechnics.** The old cap projected as much as 61 cm past a straight climbing line. The body and hand probes reached their 30 cm search limit. Retain 7.2% of the large-scale undercut on the climb itself, feather back to full relief and keep the adjacent untraversed ledges intact. Bring the hips over the handhold before stepping back to the authored endpoint. Check the four climb lines at 25 mm height intervals and nine lateral stations per level, then compare the skinned figure against rendered triangles on ascent and descent. No new texture or shader. The stairs, ramps and rock away from the links retain their previous construction.
- **Limits.** These are sampled intersections and finite bounds. Boots still enter the rock by up to 43 mm at the gun, and the middle climb has up to 18 mm hand overlap. The east toe has little positive purchase at 551–558 and the final step feels light. The cut edge is thin, the side mapping stretches in places and the selection circle still detaches. Check all of these in `stone-crossings.jpg`, `stone-arrivals.jpg` and `transfer/{control,ledge}/`. On M02 the hands and knees have measurable overlap within the existing animation tolerances. A free arm can still curl in too early and the pelvis stiffens over the tallest stakes. Further refinement remains open.

| Crossing | Graphics | Movement | Direction |
| --- | --- | --- | --- |
| M02 control | 4/5/6/5/6/5/3/2/—/3/4/5/—/4 | 4/5/5.5/5/5.5/—/2.5/2/—/3/5/5.5/—/3.5 | 3/4/5/5/5/—/3/2/—/2/3/4/7/3 |
| M02 opening trial | 5/6/6/5/6/5/3/3/—/4/7/6/—/5 | 3.5/5/5/4.5/5.5/—/3/3/—/3.5/5/5/—/4 | 4/5/5/5/6/—/3/4/—/4/6/5/—/5 |
| M02 press | 5/6/6/5/6/5/6/5/—/6/7/6/—/6 | 4.5/5.5/5.5/5/5.5/—/6/5.5/—/6/6/6/—/6 | 5/6/5/5/6/—/5/5/—/5/6/6/6/5 |
| M08 control | 4/4/6/5/6/5/2/1/—/2/4/5/8/3 | 3/4/5.5/5/5/—/2/1/—/2/4/5/6/2 | 3/4/5/4/5/—/2/1/—/2/4/4/7/3 |
| M08 ledge | 5/6/6/5/6/5/6/5/—/5/7/6/8/6 | 5/5.5/5.5/5/5.5/—/6/5.5/—/5.5/6.5/5.5/6/5.5 | 5/6/5/5/5/—/6/5/—/5/6/6/7/6 |

**Routing check.** On M20 the ladder test starts standing, whereas the Green Beret starts that mission crawling. At (21.4076, 23.5) a move order to the small tank roof redirects the standing soldier to (21.25, 24.25) on the ground. The tank's body clearance mask covers both ladder endpoints. The crawling soldier receives a route via link 1. The published browser build and headless planner agree for matching stances. Record the standing detour. Test the two crawl orders independently, turning back immediately and again after a two-second stop. The original ladder test did not cover either case.

**M20 at ground level.** At (36.25, 2) crawl forward after turning the camera to −0.4102 radians. Chromium on the released and candidate builds stopped at (36.435, 1.825). A full stride passed the line test but its route turned towards (36.75, 1.75). Check shorter steps with the same clearance planner before committing to a turn. In the new 51-tick check the player reaches (36.641, 1.373) and stops on release. Leave ordinary clicks free to detour.

On the small tank the closest of three forward head rays gave 58 mm before the return, below the 70 mm check. The step was too long. Shortening the step restored 200 mm at that point, but on stopping, the prone pose still ran into the tank. The usual squat put a boot into steel. Turning to lie along the grating fouled the tank too. Measure the grating under the knees and use the supported side. Keep the feet tucked and brace before reaching back for the ladder. The crawl order still sets detection height, even though there is physically no room to lie out flat on this particular platform. In Chromium the late step, release and return gave 146 skinned mesh samples without a measured rail crossing. These samples check the exposed face of the tank and the two rail ends by the ladder. They do not prove clearance for every action at the tank. See `graphics-proof/keep-loss/tower/trials.jpg`.

**Cost and evidence.** M21 Low in Firefox, alternating the two versions four times per camera with 72 measured frames per build. Across 22 camera medians, 18.375 to 17.875 ms and 324 MiB on both sides. The median of the paired changes was +0.625 ms, with a +2.75 ms increase in the nave. This is a separate, static architectural test. For the other crossings, compare the interval log in `ridge-pairs.csv` with `timber-pairs.csv`. The M01 sample at tick 255 had the same median draws, triangle count and textures, with 7.78 to 7.20 ms per frame. At nine M08 cameras the scarp lost 3,016 triangles per view and the median draw and texture counts held steady. The middle views were slower in this sample, from 6.70 to 8.98 ms. Repeat the two M08 middle views in control, revision, revision, control order with 80 measurements at each stop. Combining the camera medians gave 8.94 and 8.58 ms. The high view alone varied from 7.8 to 9.7 ms with no code change between those two runs. These measurements include readback. See `intervals-motion.csv` and `across-113.jpg`. Fold runs represent viewport tests on the desktop GPU.

#### Frustrate Retaliation • passing a prone marksman

The stop at M20 had kept the Green Beret well short of the No. 4. With the stop repaired, use that longer approach as a second control. Replicate it at 60 ticks/s after 43 ticks of settling. Hold W for 51 ticks then release. Cue the Sniper’s actual aim and shooting clips at ticks 76 and 108 on the QA page. Follow the bolt and return to rest through 230. No shot or damage order is necessary. See the [prone reference](materials/sources/crawl-clearance.png) and [record](materials/sources/crawl-clearance.json). Higgsfield reported 975.33 before and after, 0 charged.

- **Control.** Check the deformed mesh and distinguish each arm by its skin weights before constructing the triangle trees. In the first 73 frames the butt crosses the left arm 30 times and the torso 18 times. Right arm clear. Recheck the triangles separately because the indirect acceleration structure permutes triangle indices.
- **Rejected A.** A planted elbow and a turn around the carrying wrist restored 37 mm of space but the muzzle pointed into the earth. The new draw clipped the head on five 60 Hz samples. Increasing the reach was a poor trade. It either still hit the head or required a much faster wrist.
- **B and C.** Keep the swivel in the palm. Pitch the gun back up, ease it off the cheek during the pass and damp the approach as the adjacent soldier changes stance. At 120 Hz, sample the draw and recovery at five pressures. At M20, compare the posed rifle, the other soldier and the shooter’s head and sleeves each tick. The smallest measured neighbour gap is 47.51 mm at tick 58. The rifle still seats in the shooting shoulder. The CPU mesh check excludes the shooter’s fitted fingers. Check the baked contact pads separately in `field-seat` and keep the close-ups. No additional geometry, material, shader or texture.
- **Open.** The supporting thumb and uniform curl can look light. On both matched builds the lower of the two elbow regions rises about 22 cm for an instant on the draw. The chest needs a better weight transfer through this arc. The first pass covers a straight approach from the side and a forward shot, without a guarantee for arbitrary overlapping routes.

| Firefox on DGX 1, Low | Graphics | Movement | Direction |
|---|---|---|---|
| Unblocked approach | 4/5/5/5/4/5/—/2/—/3/4/5/—/3 | 3.5/4/4.5/4.5/4/—/3/1.5/—/2/4/4.5/—/2.5 | 3/5/5/5/4/—/—/2/—/3/4/4/—/3 |
| Tuck A | 5/6/5/5/4/5/—/5/—/5/7/6/—/6 | 4/5/4.5/4.5/4/—/5/4.5/—/4.5/6/5/—/5 | 5/6/5/5/4/—/—/5/—/5/6/5/—/5 |
| Tuck C | 5/6/5/5/4/5/—/6/—/6/7/6/—/6 | 4/5/4.5/4.5/4/—/5/5/—/4.5/6/5/—/5 | 5/6/5/5/4/—/5/5/—/5/6/5/—/5 |

Keep local comparisons in `graphics-proof/keep-loss/tread`. Use `duo0` and `duoC` through the forward shot, `back0` and `backC` for the return. Retain the first rejected carry in `duoA`.

### Keep, cliff and gorge • pass 114

During the reverse shot through the ruined keep a green stroke appeared on the tower. The tower, smoke and soldier were unchanged between the full frame, path-only and ring-only renders. The selection mesh bridged two floors with incompatible ground offsets. The dashed guide also sampled the low ground behind the climb. Inspect the 13, 20 and 26 m levels in both directions before judging a dark opening.

| Same order on Low | Control | Revision | Evidence |
|---|---|---|---|
| M21 Operation Valhalla, two ladders each way | 866 of 1,153 frames per state stretched by over 30 cm, up to 13.66 m | No vertical stretch in either run. Largest consecutive path height difference 25.43 → 0.99 m. | Intact in Chromium and damaged in Firefox. Compare T199, 314, 490, 682 and 788 with both overlays, then separate them. |
| M11 In the Soup, behind the bunker | At T60 the marker sat on the building. The preview crossed the crest at T174. Up to 6.77 m of stretch. | 230 → 0 of 434 frames over 30 cm. Maximum 6 mm. | The first revision hid the ring under the landing. The next restored it but ran thin dashes along the trouser leg. Stop at the head and hand on the way up and the heel on the way down. |
| M18 Before Dawn, ravine | The ring folded back on itself at T210. Up to 4.15 m of stretch. | 632 → 0 of 2,901 frames over 30 cm. Maximum 12 mm. | Follow the actual bed, including the drop and the obstacle at the lip. A 1.53 m change in the guide remains over the steep bank. Check downhill bracing and sole contact separately at T195–240. |

These are directed movement tests with nearby guards held for composition. Each pair has the same simulation times, positions, animation labels, camera matrices and draw counts. Test detection and pacing separately with the normal campaign replays. Local `graphics-proof/marker-heights/` has `before`, rejected `trace`, `guide` and final `seat` for the two climbs, `guide` for M18 without handholds. `m11-clear.jpg` shows the crest and both travel directions. The timed measurements use a GPU readback. They include rendering, driver overhead and the wait for the result.

In all 31 maps, sample 35 climbs, 3 shallow ladders, 27 walkable runs, 38 vertical ladders and 38 quays. Compare 66 poses per link, including the approaches. The number of samples where the ring alone spanned more than 30 cm fell from 2,282 on 47 links to zero of 9,306. These probes test the marker at fixed positions. Use the directed runs above for the final hand and heel clearance.

In the ruined M21 keep, alternate the original and revised renderers on the same four frozen frames. Then reverse the order in a new DGX1 Firefox session. Each session has 512 timed frames on each version after warmup.

| Firefox Low at 1536 × 864 | Median ms | 90th percentile ms | Frames/s at median | Draws | Triangles | Texture estimate MiB |
|---|---|---|---|---|---|---|
| First | 30.0 → 30.0 | 39.0 → 42.7 | 33.3 → 33.3 | 301–440 | 1.92–2.64 M | 321.0 |
| Reverse | 21.0 → 21.0 | 30.0 → 31.0 | 47.6 → 47.6 | 301–440 | 1.92–2.64 M | 321.0 |

These are frame costs with readback. Browser presentation, gameplay frame pacing and handset costs remain separate. At T490 the first block of 32 new frames in the reverse trial was slow (31 ms median against 22 ms). Keep all blocks. The median across the four viewpoints hides that difference. The original 90th percentile there was 25 ms and the revision measured 36 ms. In the separate climb runs the marker update itself took 0.078 → 0.070 ms in Firefox and 0.047 → 0.045 ms in Chromium.

| Review | Graphics | Motion | Direction |
|---|---|---|---|
| Control | 4/5/6/5/6/4/—/—/—/3/3/5/—/3 | 4/4.5/5/4/5/4.5/5/3/—/3/4/5/—/3.5 | 3/4/5/5/5/3/4/2/—/2/3/3/—/3 |
| First trace | 5/6/6/5/6/6/—/—/—/5/6/6/—/6 | 4.5/5.5/5/4/5/4.5/5/5.5/—/5/6/5/—/5 | 5/6/5/5/5/5/5/5/—/5/6/6/—/6 |
| Measured guide | 5/6/6/5/6/7/—/—/—/6/8/6/—/6 | 4.5/5.5/5/4/5/4.5/4/5/—/5/6.5/5/—/5 | 5/6/5/5/5/5/6/5/—/6/7/6/—/6 |

All three reviewers retained their scores after trimming the route clear of the climber. The arc against fog at T490 is faint. The fighting galleries and HQ share 42 dark shutter-sized recesses. Treat those next, separately from the taller cross-shaped firing slots.

### The tower galleries • pass 115

**Improved, open.** The 36 watch ports and six headquarters windows shared a small aperture in pass 112. An inspection from the upper storey revealed a second problem. There was no floor or wall behind the shutter. From inside the tower the camera saw the back of a detached plate. The galleries remain closed to the player.

1. Check the [Nuremberg mantlets in figure 19](https://fr.wikisource.org/wiki/Dictionnaire_raisonn%C3%A9_de_l%E2%80%99architecture_fran%C3%A7aise_du_XIe_au_XVIe_si%C3%A8cle/Cr%C3%A9neau) for an iron pivot under cover and the [RDK survey of crown glass](https://www.rdklabor.de/wiki/Butzenscheibe) for roundels and glazed offcuts. The [Higgsfield reference](materials/sources/fort-roundel.png) guided wear and daylight. [Prompt and receipt](materials/sources/fort-roundel.json) record 975.33 credits before and after. Cost 0. The study is 2,405,006 bytes in documentation only.
2. Keep each 420 × 550 mm opening on its radial axis. Cut the inner lining with the outer wall, 362 mm apart. Add floorboards, a ceiling, lateral timber screens and a circular stair wall. Turn the oak up under the lintel. Seat a closed leaf on its stops and pin the stay of a raised leaf to its strap and shoe. These are fixed installations.
3. Recess 133 mm panes 220 mm into the headquarters. Keep the sky behind the lead and the far hillside visible through the glass. Reject A’s white band across the bars. A render-order change failed in isolation. Depth writing fixed the band. B’s highlights looked like targets. C revealed a gable and roof inside H03 and H05. Trim only the buried part and check the view to a folded curtain at three points across every pane assembly.
4. Reject D’s vertical join, E’s stripes and the sharp reflections in F and G. The smaller rotated sample crossed unlike edges of a dirt scan. Reflect its coordinates inside the image and fold its original gradients with it. Vary the slope of each pane, soften the pontil scar and average the lead when its width falls below a pixel. Reflections use the existing environment probe. No extra reflected scene, night variant or lamp in the daylit gallery.
5. H exposed a repeated torn label at T04, T13, T16 and T18. Cut the whole length above it on the source oak, including normal and roughness. Reduce indirect light on the stair in I. T20 reads deeper. In T22 the stay hides behind the raised timber in the reverse view. The pin and shoe are visible from the outer cheek.
6. Inspect the frame wire, UV checks, base colour, normal and roughness alongside the shaded pass. On DGX1 Low the scans use BC7 and 8× anisotropy. Base colour is sRGB and data is linear. Oak and iron have 512-pixel maps with ten mip levels. Dressed stone has 256 with nine. The rough glass uses a 128-pixel scan with eight levels plus a procedural millimetre pattern. Base density is 3.2 px/cm along the board, 2.53 across it, 5.12 on iron and 1.28 on dressed stone. These scans alone fall short of the 10–15 target.
7. Exercise the playable Spy camera from the ground, rampart and court. Inspect the sealed rooms in both directions separately. Compare all 42 exterior positions and the original projected cameras even where a roof crops out the window. The centred tactical views include the gallery. Hold all solids and patrol routes fixed.
8. Time 10 fixed Chromium Low views in alternating order. Six blocks per camera, 16 measured renders per block per build. Across camera medians, readback cost went from 14.13 to 14.03 ms, draws 358 to 361 and triangles 2,055,449 to 2,105,445. Both used 315 MiB at the median. Median of the paired GPU differences was +0.13 ms across 480 valid GPU queries per build. T18 front took 1.8 ms longer and T20 sight took 2.15 ms longer including readback. Keep both in view during the wall repair.

| Separate DGX1 captures | Before median / p90 ms | I median / p90 ms | Peak texture MiB, both |
|---|---|---|---|
| Firefox Low, 315 samples | 17 / 24 | 18 / 25 | 315.98 |
| Firefox adjacent repeat of control, same revision | 18 / 27 | 18 / 25 | 315.98 |
| Firefox second run, I first and control second, 315 samples | 16 / 24 | 18 / 26 | 315.98 |
| Chromium Low at Fold width, 96 samples | 12.50 / 24.2 | 10.6 / 19.5 | 309.80 |
| Chromium High, 72 samples | 31.2 / 41.9 | 22.4 / 31.1 | 529.53 |

Median and p90 include a pixel readback on a stationary scene. The alternate order test isolates the builds more closely than the independent loads. The latter do not establish a speedup. Fold used a simulated viewport on the workstation. Firefox time to mission varied from 20.88 to 25.23 s on the control compared to 25.21–25.56 s in I. Check the extra 1–2 ms in Firefox again after the next change.

The damage check uses six cameras and one staged hit on the headquarters. The glass mesh has 36 visible vertices while intact and zero at the instant of the hit and after 0.2, 1, 5 and 12 seconds. The 42-window ray sweep excludes the translucent weather layer from solids. Including that layer intersects 351 rays across T07, T11, T12, T14 and T23. Switching off the weather layer confirms a faint streak in T07. See `ghost.jpg`.

**Cold Iron.** After the first-tick fix, both browsers kept the original fort with 42 children. All 108 camera pairs at 1.50 s on Low have identical JPEGs, draws and triangles. Across the timed views Firefox took 24 → 21 ms and Chromium 19.7 → 19.6 ms including readback. The second set of windows in this check remains visually unchanged. See `first-tick115.jpg`, `proof-115/cold-iron.csv` and `proof-115-fort/compare.csv`.

**Shadow review.** At the largest full-frame change in the H04 sweep, the left wall and the leaded light darken in one step on both versions. The mean change in reduced luminance is 17.83 before and 17.86 after on a scale of 255. See `shade115.jpg` at frames 32 to 34. The camera is at 30.55 m. The shadow fit assumes a 16 m column. Reprojecting H04 into the fitted shadow volume gives margins of −1.80, +0.05 and +1.82 m. The three reviewers flagged insufficient coverage, also a risk on the parapet. This calculation uses a short focus on a recorded camera and samples window centres. It cannot establish a visible jump in the Spy’s play view. Inspect live matrices, corner coverage, nearby contact shadows and the illumination on the same patch of masonry on both passes. Keep this defect open alongside the wall seam.

Scores follow the 14 criteria in AGENTS order. A dash means no grade. The three reviewers saw the captures and timing logs independently. The panel still sees crisp sill edges, coarse stair masonry, dark stays and six overly regular glass centres. An old vertical texture seam remains on the curved wall right of T18, at about x = 1188 in the 1536-pixel front view. Check T04 too. The surrounding masonry needs a continuous unwrap.

| Review | Graphics | Motion | Direction |
|---|---|---|---|
| Control | 3/4/4/3/4/—/—/—/—/3/5/4/5/3 | 3.5/4/4/3.5/4/—/—/3/—/4/5/4.5/5/4 | 4/5/5/4/5/—/—/—/—/5/6/5/5/5 |
| A | 5/6/4/5/6/—/—/—/—/5/—/6/—/5 | 4.5/5.5/4.5/4.5/5.5/—/—/5/—/5/—/5.5/—/5 | 5/6/5/5/6/—/—/—/—/6/—/6/—/6 |
| C | 5/6/5/5/6/—/—/—/—/5/—/6/—/5 | 5/6/5/5/6/—/—/6/—/5.5/—/6/—/5.5 | 5/6/5/6/6/—/—/—/—/6/—/6/—/6 |
| H | 6/7/6/6/7/—/—/—/—/6/—/7/7/6 | 5/6/5.5/5.5/6/—/—/6.5/—/6/—/6/5.5/6 | 5/6/6/6/6/—/—/—/—/6/6/6/5/6 |
| I | 6/7/6/6/7/—/—/—/—/6/—/7/7/6 | 5/6/5.5/6/6/—/—/6.5/—/6/—/6/6/6 | 5/6/6/6/6/—/—/—/—/6/—/6/6/6 |

The local survey folder is `graphics-proof/valhalla-lights`. Keep the failed trials alongside `loopholes` and `settled`. See `gallery-study.jpg`, `full42.jpg`, `raking-light.jpg`, `borrowed-wood.jpg`, `damage115.jpg` and `proof-115/`. The contact sheet `roundup115.jpg` includes three unmodified controls from the other strongholds. On E05 the raised black panel on the radio casemate remains open, on E01 the dark glass behind flat shutters, and on M06 the diagonal wall across a barred opening. The controls in `before/cr` and `pane/cr` match byte for byte across 60, 72 and 36 JPEGs respectively. They are separate loads hours apart. Their times also moved, from 7.7 to 10.6 ms, 5.9 to 7.9 ms and 7.8 to 15.3 ms respectively, with identical draw and triangle counts. Use adjacent alternating tests for cost comparisons.

### Sun above the wall walk • pass 116

**Keep the lighting change. Castle construction remains open.** A bright edge travelled across whole blocks on the wall behind H04. At H00 the Spy could trigger a smaller flash by turning on the parapet. The camera could look far above the two planes used to fit the shadow. The wall sample crossed from 1.01 m outside the map to 0.84 m inside between frames 32 and 33.

1. Reuse the [gallery reference](materials/sources/fort-roundel.json). Compare the shade at the return with the full exterior wall. [Shadow texel snapping](https://learn.microsoft.com/en-us/windows/win32/dxtecharts/common-techniques-to-improve-shadow-depth-maps) steadies translation. It cannot by itself cover a high receiver or prevent changes in scale.
2. Test the ground fit and the shadow projection separately. Keep the original data measured by the simulation. In the drawn world register the nine flanking galleries, the round keep gallery and the donjon once each. The receiver boxes fade into the fit from eight metres to one metre before entering the view. Clip the perspective rays at 45 m or 22 m beyond the point in focus, whichever is farther.
3. A covered the wall but the jamb still changed by 10.93 levels in one step. B bounded the horizon rays and still reached 12.23. C steadied the local scale but missed roof lights. Bringing in the donjon in D unsettled the jamb again. E stabilised the upper storey but left 111 misses in 35,380 virtual aim tests. F included the centre of the clipped arc. G keeps F and excludes a duplicate bound from the gameplay build. Keep all those comparisons in the local study.
4. Hold a lower bound on light-map width through a near turn. When a single lens looks up, its low corner limits how much invisible ground to include. For multiple players fit the full union. Preserve the original orthographic fit on other maps. No second shadow pass, new render target, filtering change or grading change.
5. Track fixed, ray-checked patches at native resolution. The finest H04 orbit used 21 × 21 pixels and both directions. Across the sun boundary peak changes on a 0–255 scale fell from 70.65 to 0.45 on the wall, 26.85 to 0.54 on the jamb and 13.99 to 1.45 on the leaded light. In the Spy's first-person turn a 5 × 5 patch over H00 changed by at most 4.44 instead of 14.72. The residual variation remains visible at high magnification.
6. Check actual shadow margins in a 35,380-pose projection exercise on 416 survey sites. All corners stayed covered in G. Repeat with the full transverse width of the 76 arrow crosses and 24 cross-mullion windows in 7,980 poses. The minimum margin was 2.46 m. These are geometric checks. A lens may lie inside a building or face an obstruction.
7. Repeat 15 complete tactical, shoulder, eye and return cycles. All 1,380 camera samples agree. After the first cycle both builds finish each cycle with 678 textures, 2,382 geometries and 222 programs. Exercise two, three, four and six split views, then return to one.
8. At the 17 Chromium Low inspection sites alternate six groups of sixteen readbacks per build and view. The median paired change in frame time was −0.20 ms. The median of the GPU changes was −0.07 ms. The median at H04 frame 32 improved from 30.20 to 26.30 ms with 204 fewer calls. At the T20 sight it rose from 28.6 to 29.5 ms and the GPU median rose from 12.87 to 16.55 ms. At the oblique turret slit the GPU median rose from 11.50 to 15.94 ms. T10 gained 229 draws at Fold dimensions. Test tighter caster rejection on these views. The median estimated texture footprint stayed at 316 MiB.

Check 1,233 matched M21 frame pairs in 16 series, including Chromium, Firefox, Fold dimensions, Low and High. For 2,075 ray-checked opening observations, the number with a corner outside the shadow fell from 624 to zero. For 1,467 surface samples the count fell from 740 to zero. These observations include repeat views. Checked 1,602 distinct resource sizes against disk. Add 162 matched views on E01, M06 and E05. Their material and geometry issues remain open.

Retest six sites switching between two loaded pages, then reverse their order. Each order used 576 synchronised readbacks per build and browser. The median of the per-site changes in Chromium was +1.875 ms and −0.325 ms. The corresponding GPU changes were +0.022 and −0.023 ms. The Firefox median stayed level in both orders. At the gate in first person the first comparison held at 29 ms and the second rose from 30 to 34.5 ms. One attempt to load both pages in reverse order closed before sampling. The diagnostic run used two allocator arenas with the same cameras, resolution, work and checks. The cause of the closure remains unconfirmed. The gateward shoulder changed from 31 to 37 ms, then from 37 to 37 ms. Firefox did not expose GPU timers. Draws at that lens held at 368, triangles at 1,981,437. Host load and test order affect these readbacks. Do not infer a game speedup.

The [council scores](../AGENTS.md#overnight-hyperrealism-council-loop) follow the 14 criteria in order. A dash means unobserved. The three reviewers studied the images independently. Their last row covers the shadow repair, before the last paired performance repeats.

| Review | Graphics | Motion | Direction |
|---|---|---|---|
| Control | 4/5/3/5/6/—/—/—/—/3/—/5/—/4 | 4/5/3/5/6/—/—/4/—/4/6/6/—/4.5 | 5/5/3/6/6/—/—/—/—/4/6/5/6/5 |
| A | 6/7/6/6/7/—/—/—/—/6/—/7/—/6 | 5/5.5/6/5/6/—/—/6/—/5.5/—/6/—/5.5 | 5/6/6/6/6/—/—/—/—/6/—/6/—/6 |
| G | 6/7/7/6/7/—/—/—/—/7/7/7/6/7 | 5/6/7/5/6/—/—/6.5/—/6.5/6.5/6/5.5/6 | 5/6/7/6/6/—/—/—/—/6/6/6/6/6 |

**Open.** Stipple remains at the jamb, and the T24 shutter hardware nearly disappears in shadow. The tower wall still has a texture seam at T18. Five openings on four towers need a surface contact check for projected drip stains. Inspect black firing slots, very even stone edges, the pale moat strip and the Spy’s coat hem. Check the narrow strips against sky at the low turret lens and the obscured H01 map view separately. The 13 other single-mullion windows have no crossbar. Keep the main gate, arch, undercroft, stair and tower underside inspections open until the reverse and grazing views pass.

### North range and clean openings • pass 117

**Keep the repair. The wall walk and the fortifications remain open.** The moat-side Spy exposed two different faults. A thin line of sky travelled up a masonry joint as the camera turned. Elsewhere the green and brown marks in the firing slots stayed put relative to the wall. Turning the weathering off cleared those slots.

1. Compare the [Higgsfield construction study](materials/sources/castle-joints.json) with the range at x104, z14. The search for an adjacent foundation was adding clearance along the wall and then rounding to 2 cm samples. Intersect the footprint with the actual end of the masonry. Put a stone course under the flags, and give the projecting ledges, walk coping and merlon caps lower faces. Keep the measured shell separate. At 1 mm steps the five slices through the joint lost 19, 19, 19, 0 and 120 rays before repair and zero afterward. Across two rows in the Spy’s view at 0.1 pixel spacing, misses fell from 34 and 44 to zero.
2. The patina consisted of flat rectangles that crossed openings. The half-round towers also used the full drum’s radius for their upper band. A tangent stain could hang 33 cm off the half-round gallery. Clip each patch against the actual visible, pierced triangles on the correct side of the building. Reuse those positions and normals. Keep the leaded lights, iron, timber and cut stone surrounds out of the receiving surfaces. Give each ridge and verge its own limit. Preserve the original random sequence, removal ranges on damaged buildings and single transparent batch.
3. Trial A closed the north joint. B cleared the openings but emitted 228 zero-area triangles at clipped course edges. Reject B. Round to render precision before testing for collapsed edges in C. Its 936 patches contain 8,720 faces. All 8,280 sloping and vertical face centres were within 0.007 mm of a receiving surface. The remaining 440 horizontal faces cover measured treads and sills. No collapsed or inverted faces.
4. Survey all 418 M21 openings with 69,406 rays, including the arms of 76 defensive crosses. Another 24 windows have stone mullions and transoms. In the control, rectangles reached into 73 openings. The table counts affected openings, including masks in transparent parts of a decal.

| Opening | Control | C |
|---|---:|---:|
| Defensive cross | 22 | 0 |
| Plain firing slit | 20 | 0 |
| Paired light | 10 | 0 |
| Gallery | 8 | 0 |
| Mullion or lancet | 8 | 0 |
| Dormer, square light, window or bay | 5 | 0 |

At matched front cameras retest all 8,294 implicated points with the patina visible, hidden and restored. Control weathering changed 5,537 samples. Of those, 4,376 changed by three or more channel levels at 51 openings. C changed none. At 60 further angles, 7,481 sample rays found no stain in front of an unrelated solid by more than 0.08 mm. Some filtered pixels at adjacent trim still changed, up to 16 levels. The 576 leaded-glass and 190 oak samples were unchanged. The separate deeper gallery check found no obstruction or daylight through the 42 backs in 6,006 rays. The 289 measured objects still contain the same 162,196 vertices.

Compare 666 Chromium Low pairs at identical cameras. At 13 inspection positions alternate six rounds of 16 readbacks per build, 1,248 frames each. The median paired change was 0.0 ms, with the same draws and texture allocation. Roughly 9,350 additional submitted triangles include repeat passes. The tower cross from the side slowed from 23.15 to 29.05 ms and from 9.22 to 12.74 ms on the GPU. A repeat at the same angle gave 29.4 → 29.5 ms (GPU 9.34 → 15.96). Loading C first, then the old version, yielded 39.05 ms on the old version and 39.60 on C (GPU 11.70 → 12.13). The first two runs flag a real concern at the tower. The spread on this shared machine rules out claiming a uniform speedup or a stable size for the penalty.

Firefox Low on DGX 1 repeated all 90 in-game camera positions. The Spy saw 33 → 30 ms under the repaired ledge, 45 → 46 ms at the shoulder and 37 → 40 ms overhead. The gate eye view cost 23 → 29 ms. Nine timed views, 864 readbacks per build. Median paired delta 0 ms, 90th percentile delta +2 ms. Median draws 297, texture estimate 320 MiB on both builds. With Chromium at 884 × 734 on DGX 1 the nine median differences centred on +0.05 ms. The cross overhead cost 23.30 → 28.25 ms (43 → 35 fps equivalent), the shoulder 22.55 → 22.60 ms (44 → 44) and the eye 19.80 → 20.85 ms (51 → 48). The slower overhead readback at this size had a 0.23 ms shorter GPU time. Physical Fold hardware is untested. Timings include readback and are sensitive to scheduling. Firefox weathering toggles at ten openings covered 4,817 samples from 40 positions. At the ten front positions, 1,091 of 1,332 samples changed by at least three levels before the repair and zero after. Reading the angled and map rays as well, the remaining 458 changes affected 447 masonry pixels and 11 trim pixels. All 349 leaded-glass and 162 oak samples stayed unchanged. No ray found a stain ahead of a separate opaque face by more than 0.08 mm. E01, M06 and E05 use other builders and serve as controls.

Three independent reviews of the actual frames followed the [council rubric](../AGENTS.md#overnight-hyperrealism-council-loop). A dash means there was insufficient evidence. The Spy holds a standing pose while the camera moves. Walking clearance needs a separate check.

| Review | Graphics | Movement | Direction |
|---|---|---|---|
| C | 6/7/6/6/7/—/—/—/—/6/7/7/—/6 | 5/6/6/5.5/6/—/—/6/—/6/6/6/—/6 | 5/6/6/5/6/—/—/—/—/5/6/6/5/5 |

**Open.** The long curtain’s projecting stones still show strips of sky in the low moat view. The northeast drum stands clear of its wall above the plinth. There is no breastwork on the west end of the north range. Check all stair and firing gaps before extending the wall. An initial 7 cm sweep covered 73 straight boundary segments in Valhalla and 12 in Cold Iron. Of these, 41 in Valhalla and nine in Cold Iron had at least one opening wider than 40 cm at the 70 cm test height. Those include legitimate gates, arc transitions and landings. The glazed crosses still need glazing depth, the defensive slots read too black, and the T18 texture break, mortar joints and repeating bonds need work.

Local proof in `graphics-proof/valhalla-lights/` includes `first-person-joint117.jpg`, `window-wash117-stoneC.jpg`, `follow-up117.jpg`, `proof-117/openings.csv` and `proof-117/angles.csv`. Control `stone0` and `sunG/walk`, trials `stoneA` and `stoneB`, accepted subset `stoneC`. The cropped plates retain the wider scene and all raw source views separately.

### Moat landings and the lifting bridge • pass 118

**Keep the closed masonry and the timber spans. The water defences are still open for review.** Two of the 31 registered maps have wet castle defences. Operation Valhalla wraps the outer ward, the north range and the long southern path in one ring. Cold Iron has a four-sided moat and a separate stretch of sea. The canals, Paris quay, rail crossing, trenches and dry ditches use other builders.

| Water defence | Measured runs | Failure seen in the control | Repair and result at 36 cm below datum |
|---|---|---|---|
| M21 | 25 outside segments, 3 along the outer ward | Faces pointed away from the water. The north wall cut across the diagonal pool. At the gates the coping hung above the bank. | Mitre the returns including the corner at (108, 10), close the bank to the toe, fit the three landings to the deck and add a foot to the five northern scarp runs. 9,935 misses in 10,394 probes fell to zero. |
| E05 | Four sides of 64 m each | The landing split the southern bank. The drawbridge had no continuous underside. | Close the landing with stone returns and seat the lifting deck on its sill. 104 misses in 5,120 probes fell to zero. |

The probes look from the water into the actual, front-facing triangles at 5 cm spacing. They test continuity at that elevation. They cannot establish swimmer clearance or prove an entire structure watertight. Follow the rim from above in the two circuit views, then compare the arrival views and the wall walk.

**What the player sees**

- Three fixed bridges have individually fitted boards and real soffits. Transverse boards, end grain and darker joints let a player see the span from the moat. The narrow western bridge used to draw two beams twice. Its new bearings sit on the bank. Keep the same measured decks for navigation.
- Cold Iron now has twenty planks across the full 4.6 m span width. The hinge follows the actual 6.6 m crossing. The old lifting gear could miss the moving lug by half a metre. Instanced links now feed into both sockets from the moving eyes. In 150 moving intervals the control repeated 50 angles. The new deck moves every interval. The 82° lift still takes five seconds. Occupied deck cells, including their exposed half-cell ends and a passenger under drag, veto lifting. The moving bridge uses the original closure schedule.
- Use the [Higgsfield study](materials/sources/waterworks.json) for the stone toe, oak and lifting gear. Damp a band of the existing stone at the waterline. The rough surface, cavity shade and ripple normals keep the bed and the masonry distinct. Low traces three scene-depth samples out to 22 m in the two sheltered moats. At shallow contact, taper the ripple and use the refracted bed when the ray misses. Retain the planar pass where available. Neither the sea nor the canal inherits the extended reach.
- In the 490 × 90 crop beneath Cold Iron’s northwest bastion, count pixels with R > 140 and G > 120. Control 29,984, A 4,261, E 3,951, G 71, H 68, J 0. The bright line at this wall is gone. The reflection still breaks near the edge of the field, especially under the moving deck. The six raw crops in `trial118.jpg` show the change. Separately, bright rectangular leaves by the gate came from an extra colour conversion and a visible particle boundary. A tapered outline and a single conversion preserve the intended leaf tone.

**Runtime comparison**

On DGX 1 repeat six Low cameras per mission in Firefox, six rounds of 16 synchronized draws per version in both load orders. This yields 1,152 samples per mission and build. Average each camera's two medians, then take the median across cameras. E05 25.25 → 25.75 ms (39.6 → 38.8 fps equivalent), 459 → 465 draws, 1.36 → 1.42 million triangles including repeat passes and 248 → 249 MiB of textures. M21 42.125 → 41.5 ms (23.7 → 24.1), 1,092 → 1,094 draws, 3.91 → 3.96 million triangles, 315 MiB either way. Median paired costs +0.50 and +0.625 ms. These scores move with load order. The gate approach in E05 went from 26.5 to 29.5 ms and the northern channel in M21 from 48.5 to 51 ms. Readback is part of these figures. The movies advance the simulation at fixed intervals.

Repeat the player approaches in Firefox Low in tactical, shoulder and first person. The six fixed poses per map give E05 23 → 26.5 ms (43.5 → 37.7 fps equivalent, +0 ms paired) and M21 43.5 → 44 ms (23.0 → 22.7 fps equivalent, +0.25 ms paired). See `first118.jpg` for the framing.

High in Chromium with planar reflections measured E05 46.275 → 45.15 ms and M21 60.15 → 60.6 ms. The per-view median differences were 0 and +3.10 ms for full synchronized draws and +0.005 and +0.03 ms for GPU time. Texture memory went from 367 to 368 MiB and held at 528 MiB respectively. At 884 × 734 CSS pixels and DPR 2 on the same desktop GPU, Chromium Low measured 17.95 → 18.2 ms on E05 and 28.95 → 29.225 ms on M21. The foldable viewport tests layout and resolution. Actual phone performance is unknown.

**Independent review of the running captures.** Rows follow the council rubric from photorealism to overall impact. Audio was unobserved. Gameplay here measures the legibility of the crossings.

| Review | Scores | Strongest objection |
|---|---|---|
| Graphics | 5/6/6/5/6/6/6/5/—/6/7/6/4/6 | The reflection fragments at frame 73. Daylight shows beneath the turret cap in frame 162. |
| Motion | 5/6.5/6/5.5/6/5.5/6/5.5/—/6/6/6.5/4.5/6 | The hoist starts and stops at constant speed. The tower pinch still needs a real swim. |
| Direction | 6/7/6/6/6/6/6/6/—/6/6/7/5/6 | Compared with the study, the coping is regular and the wood has little runoff or wear. |

**Still open.** The control and J agree on the grid. That includes a defect. At ground level 494 swimmable cell centres fall inside the nine decorative shafts, of which 205 also admit a walker. The battered feet extend farther. At the east half-round tower only about 0.52 m separates the stone and the opposite bank at the surface. The open water grille leaves about 10 cm above datum. The campaign route leaves the Marine in the meadow. A separate live movement probe puts him 65 cm inside the east tower. In E05 he crosses the raised leaf from (56.25, 99.25) to (56.25, 93.25) in 175 steps. See `valhalla-lights/routes-control119.jpg`. Check both paths again with corrected clearance. Also check the northeast drum, the turret roof gap, the other underside faces and the exposed upper walks.

Local comparison in `graphics-proof/shadow-six-118-moat.html`. Movies `shadow-six-118-drawbridge.mp4` and `shadow-six-118-water.mp4` in the same folder. Controls in `valhalla-lights/wet0/`, accepted sequence in `wetJ/`, trials A–I, inspection data in `proof-118moat/`. Raw cameras and hot-path timings stay alongside the captures.

### Open field reviews • 29 December

Run the [council loop](../AGENTS.md#overnight-hyperrealism-council-loop) on actual game footage. Capture the same frame in isolation and in play, then repeat from shoulder height, at tactical zoom and with a narrow viewport. Check every affected map against the [mission inventory](graphics-coverage.md). An existing material or a test scene does not close a class.

| Area | Starting evidence and next check |
|---|---|
| Backpacks, shoulders and casualties | M11 Driver sitting 2.4 s into a survivable blast had 81 mm under his seat. Check the belt case, sling, kit ground contact and adjoining actors. Verify after moving, interruption and death separately. Probe individual limbs as well as minimum body height. |
| Trousers, ankles and flex | Follow the Green Beret’s seat and thighs and the two cuffs over the boot at full extension. Check the smock and gaiter studies against all 120 human rigs. Inspect load, cloth and tendon changes at the elbow and knee. |
| Stacked logs and rural fences | Inspect bark, cut rings, checking, fasteners, local moss, snow and support points. Compare split timber and rural paling. Retain military mesh where the perimeter guards a base. |
| Rolling stock and aircraft | Start at E04. Check the shunter, wheels and tracks against the winter studies. Separate drawn, moving and destroyed models. Check canopy, skin joints, bearings, silhouette, scale and markings of every aircraft. |
| Explosions and impact | Inspect flash, reflected light, dust, fragments and fire through the remaining scorch. Match physical arrival to reaction, weapon drop and sound. Listen to the shot, alarm, occlusion, breathing and ambient bed individually and in the mix. |
| Sea, river and pond | Separate open-water swell, current and sheltered reflection. Check ripples, wetted waterline, shallow depth, disturbance and boat contact in motion with the river foam and ice studies. |
| Trees, undergrowth and soil | Inspect roots against raised lawns, angular crown edges at close range and seasonal masks. Compare soil, road and bank joins including M08 and M10 from below. Keep the visual shoulder distinct from the navigation boundary. |
| Buildings and castles | Audit individual panes, wall returns, lintels, rain stains, shutter hinges and light behind openings. Check battlements, tower and gate silhouettes, mortar depth, ivy, snow and torch contact up close and at range. |
| Whole campaign | Rotate through 31 maps. Check the README, overlays and mission objectives against the game. Keep the gallery local and include rejections and actual timing. |

TREEGEN-STEER-20261229-0816 • Use [TreeGen Studio](https://github.com/SamG-Coder/ProcThreeTree/releases/tag/v2.31.0) as a reference. Evaluate each species and its normal-map orientation. Test seasonal PBR bakes against upward snow load, wet-side moss, drought and char masks. Carry gusts through trunk, branches, twigs and leaves in the colour and shadow passes. Compare silhouettes and shadow motion through each LOD boundary. Check for visible cards, stale shadows, haloes and shimmer. Verify rights and attribution before importing any source or asset. No TreeGen code or textures imported here.


### Open reviews • 28 December

- Test E02 coping, E04, the M11 bend and M14. Check the grounded M06 half-track and then the rest of the moving and damaged fleet.
- Revisit the Sniper’s sling transfer and shoulder web, cuff-to-sleeve contact, and the service coats. Compare the 120 head and shoulder measurements in motion.
- Compare cold shoulder entry and rapid switches back to the tactical pointer. Audit impact poses, weapon drop and the support under the resting body. Check tree attachments and grass at ground level.
- Check dunes, sand, scarps, boulders, water edges and the eight snow settings (M01–05, M07, E06–07). Audit roofs and façades together for repeating bays, slate, plaster, sheet metal, tile, wood and local repairs. Revisit vegetation, flowers, barrels, armour and vessels.
- Compare existing and revised light shafts, material maps, planar reflections, atmospheric perspective and close-only depth of field. Keep tactical markers, sight cones and silhouettes sharp. Compare frame time and memory on both wide and fold layouts. Keep the before, rejected and accepted frames.
- Use the new Higgsfield face and costume studies across the 120 human entries. Follow the hat, skin, hair, clothing, hand and equipment registers through all distances. Ten nonhuman models have their own geometry.

### Credit ledger

118 used one [waterworks study](materials/sources/waterworks.json) with Higgsfield `nano_banana_3` for the bank and hoist. 974.83 → 974.33 credits. The 2,257,547-byte reference stays out of the game download.

87 reuses the [Higgsfield grip study](materials/sources/syringe-grip81.json) and the existing wool. The timestamped balance checks before and after both read 976.33 credits. No generation or spend.

88 reuses the Seine granite and coursed masonry sources, road setts and existing iron. No new generation. The last observed balance was 976.33 Higgsfield credits.

Billing is per source, shared across all rows that use it. The first tile and effects sources cost 0.5 Higgsfield credit each. The face studies cost 0.12 each. No game captures, retries of read-only status checks or local derivatives are billed.

| Set | Status | Credits | Remaining |
| --- | --- | ---: | ---: |
| Limestone pilot | Source and wrap proof, pending building integration | 0.5 | 1,009.5 |
| S H W | Three sources, one character field | 1.5 | 1,008 |
| Flame, carbon smoke, ash smoke | Original sources retrieved, pending fire pass | 1.5 | 1,006.5 |
| Soot, blistered enamel | Original sources retrieved, pending fire pass | 1 | 1,005.5 |
| First four sitters | Rejected for graphic framing or stylisation | 0.48 | 1,005.02 |
| Three sets of four frontal studies | Registered to the portrait atlas | 1.44 | 1,003.58 |
| Through the transport headwear studies | Includes mission key art and clothing prepared separately | 15.25 | 988.33 |
| Bark and cuttings | 18 sources prepared for trees and ground vegetation | 4 | 984.33 |
| Grass, soil and leaves | Three more sources awaiting material work | 0.5 | 983.83 |
| Tailoring, moustache and eyewear | Four studies for collar, face and fit corrections | 1.5 | 982.33 |
| Field notebook | World-derived ink and live positions | 0 | 982.33 |
| Vehicle materials | Paint, worn steel, rust and boards prepared for the fleet | 1 | 981.33 |
| M16 wrecks | Two included period studies | 0 | 981.33 |
| Seine | Two included scans for the walls and coping | 0 | 981.33 |
| Road wrecks | Five earlier material scans, two earlier studies, no new jobs | 0 | 981.33 |
| Desert ground | Sand, gravel, hardpack and sandstone for the next pass | 1 | 980.33 |
| Snow and shore | Wind crust, gneiss, wet sand and limestone for the next pass | 1 | 979.33 |
| Mission dispatch recovery | Reused 33 illustrations across the 31 pages | 0 | 979.33 |
| Burnt armour | Four shape studies and two included surface scans | 1.5 | 977.83 |
| Sight overlays | Computed from sight rays and scene depth | 0 | 977.83 |
| Title and four theatres | Six accepted sources and two rejected drafts | 1.50 | 976.33 |
| Wadi and joints | Two included sources for the rock matrix and hardpan. Reuse the earlier four. | 0 | 976.33 |
| Body and terrain references | Two sand and four costume studies for upcoming reviews. One request deferred by the concurrency limit and completed afterwards. | 0 | 976.33 |
| Face, uniform and stone studies | Two three-view head studies, two paired uniform studies and two mineral scans for upcoming passes. All six included. | 0 | 976.33 |
| Harbour stones | E08 setts and granodiorite. Two included jobs. | 0 | 976.33 |
| Winter roofs | One crust scan, three barn studies and two Sniper jaw views for the next rig review. Six included jobs. | 0 | 976.33 |
| Façade references | Paris standing seam zinc and limewash, two included studies. Raw borders need correction before use. | 0 | 976.33 |
| Field enclosures | Two snow and pine studies, two timber enclosures, an airfield perimeter and precast concrete. Reuse the fir, rust and steel samples. | 0 | 976.33 |
| Freight | Two included case and drum studies. Reuse timber, iron oxide, paint, steel and waxed duck. The historical timber and oxide charges stay with the original batch. | 0 | 976.33 |
| Fit and facial details | Nine earlier Higgsfield references. Original panto and silver whisker receipts each record the existing 0.75 charge. | 0 | 976.33 |
| Paris market reference | One included study of apples, cabbages, citrus and the poplar boxes. Pending the market pass. | 0 | 976.33 |
| Carry and dress | One included sling study. Reuse three pose and two lapel studies. | 0 | 976.33 |
| Water and ice | Two included Higgsfield studies. Pack the river ice and foam detail into one map. Preserve the coarse coverage. | 0 | 976.33 |
| Sniper follow | One copper jacket study. Two included optical studies stay local with the rejected trials. Reuse the sling and head references. | 0 | 976.33 |
| Last stride | Animation timing only. Reuse the fitted cast and prior references. No new images generated. | 0 | 976.33 |
| Shoulder sight | Four included studies of a hand on walnut, folded skin, walnut and blued steel. Reuse prior optical, copper, grip and sling studies. | 0 | 976.33 |
| Round contact | One included wool and lint study. Use prior smoke and copper studies. | 0 | 976.33 |
| Optical alignment and stock fit | One included walnut and metal inlet study. Reused steel and wire studies for the camp gate. | 0 | 976.33 |
| Rifle lift and hands | Two included Higgsfield studies of finger spacing and short, worn nails. | 0 | 976.33 |
| Open hands | One included Higgsfield study of relaxed fingers, the thumb and the palm arch. | 0 | 976.33 |
| Winter light | Reused wind crust, wind slab, gable drift, river ice and roof thaw. One included winter railway study for the track comparison. | 0 | 976.33 |
| Winter railways | Reuse the winter railway study from pass 60. Add the freight axle and dockyard tank engine. Three receipts at zero credits. | 0 | 976.33 |
| Smock and gaiters | Two included Higgsfield studies of a turned hem, wool roll and web anklets. | 0 | 976.33 |
| Load and recovery | One included ground study. Reused field kit and engineers. | 0 | 976.33 |
| Rifle handover | Two included studies of prone wool and the Driver’s front grip. | 0 | 976.33 |
| Sling through a fall | Reuse the field sling and haversack at rest studies. | 0 | 976.33 |
| Texture uploads | Reuse existing material library for timing checks. | 0 | 976.33 |
| Footwear and stair support | One included boot study and the earlier web anklet. | 0 | 976.33 |
| M15 street | Three interior studies, boulevard, slate and painted fascia. Reuse limestone and timber. | 0 | 976.33 |
| M15 pavement | Two included mineral and mastic studies. Reuse the street reflection from pass 70. | 0 | 976.33 |
| First person | Two included studies of rifle and pistol carry. Reuse the field kit, hand and sleeve library. | 0 | 976.33 |
| First-person grips, No. 32 and Sapper | Three included Higgsfield studies of palm contact, glass and a wrapped load. | 0 | 976.33 |
| Sapper placement and recovery | Reuse the Higgsfield [parcel](materials/sources/parcel77.png) and [palm](materials/sources/palm-seat77.png) studies. | 0 | 976.33 |
| Sapper recovery and steep pitch | Reuse the [grip](materials/sources/palm-seat77.png) and [parcel](materials/sources/parcel77.png) studies. | 0 | 976.33 |
| Syringe at the eye | [Higgsfield hand and thumb study](materials/sources/syringe-grip81.json) plus the field grip library. | 0 | 976.33 |
| Radio and firing switch | [Key study](materials/sources/radio-key82.json) and [tuning panel](materials/sources/tuner82.json) with the existing palm and fibre references. | 0 | 976.33 |
| Trap casting | [Higgsfield study](materials/sources/field-spring83.json) with the earlier palm and winter cloth references. | 0 | 976.33 |
| Paving and contact | Reuse [quay mineral](materials/sources/pave71.json) and [field spring](materials/sources/field-spring83.json). No new generation. | 0 | Last read 976.33 |
| Moving field spring | Reuse the [steel reference](materials/sources/field-spring83.json), hand and wool studies. | 0 | 976.33 |
| Recovery and drag | [Higgsfield field exercise](materials/sources/field-drag93.png) and [prompt](materials/sources/field-drag93.json). One credit billed in pass 93. Pass 94 reuses it for the posture and loose wrists. | 1 | 975.33 |
| Guard roll | [Higgsfield pose study](materials/sources/roll98.png) and [prompt](materials/sources/roll98.json), zero billed, 975.33 before and after. Belt and sleeve handoff reference only. |
| Paris wall | [Wet iron study](materials/sources/wet-ladder.png) and [prompt](materials/sources/wet-ladder.json). Reference only. | 0 | 975.33 |
| Spy uniform | [Clothesline reference](materials/sources/linen.png) and [prompt](materials/sources/linen.json). Reuse the coat fibre source for the cloth atlas. | 0 | 975.33 |

### Shot rotation

118 follows the Cold Iron keeper under the raised leaf, looks up from the Valhalla sluice, crosses all three fixed spans and compares both circuits from above. The playable control is Paris. Next follow the swimmer at both gates and around the nine drums. Then return to the Paris park tree and the guard posts.

117 follows the Spy under the northern ledge, the gatehouse, the church glazing and a curved tower. Keep the daylight beneath the curtain caps and the northeast join in the next inspection.

116 follows shaded stone, leaded glass and the Spy on the M21 wall walk. E05’s casemate, an E01 shutter and an M06 barred opening stay visible. Next inspect T18’s stone joint, the stains over five openings and the wall behind H04.

115 compares the upper watch shutters, crown glass, Spy approach and demolition in M21. E05, E01 and M06 share the four-mission contact sheet. Next follow the masonry joints on the tower curve, T07’s floating stain and the light at H01.

106 checks the folded boat, shoulder support and carrying loop on M02 and M04, the M03 bank and swim, M13 Fold and M19. Next compare interior views in moving vehicles, including the driver's sightline and the hands.

105 compares the pegs, pocket relief, two-sided wool and cap in M03, the M16 balcony, the M21 line and the kit action. Check the other five settings at the same beats. Next follow the folded boat at the straps, then check the steering wheel, cab glass and canal launch.

104 follows M16 from the canal and street. Check the free rise as well as the recorded crawl. Next show the Spy taking a uniform in three climates, then sit in a cab and look down at the controls of a moving boat.

103 follows the M02 loop from the left shoulder to the bank and back, checks the waterline on hold and compares the same five missions. Next check the M16 swim exit from the stair and the water, then the Spy at the line and boat interiors.

102 follows the M02 close valve pull and the M03 folding action from the bank. Inspect the M01, M13 and M19 launch points. Next follow the lift under the bundle, the Spy’s hands at a collar and the view from a moving cab.

101 follows the M16 swimmer and both landings. Check the boot in cold water on M03 and the stowed gun on the M15 ironwork. Next follow the palms, webbing, pull cord and boat skin while unfolding the raft, then inspect the Spy’s uniform pickup and each type of cab.

100 checks the climbing suit, harpoon mount, signal ring and material sounds on both Paris banks. Compare the M16 apron and the M03 winter bank. Next take the diver below the lip of the basin and inspect the boat in motion.

99 returns to M15 at the waterline and above the coping with opposite bank, tactical and moving views. Contrast the M16 channel and M03 ice. Next take the marker and sling through a complete crossing, then board the river launch.

98 compares the turn in M00 and M03 at ground level and from above, with gunner, wool and tropical tunic close-ups in the yard. Next rotate to the waterline and quays, including the Marine's exit and a boat under a Paris arch.

97 leads with the grip and backward turn in the M00 yard, a wounded Sniper and the Spy in M03 snow. Compare the tactical bridge keeper in E05 and the restraints in B00. Next show the pickup from ground level and the forearms during a shoulder change, then the Paris quay and canal exits.

96 compares the Beret and Spy from the guard's boot line, over the shoulder and above the M00 yard and M03 snow. B00 and E05 are controls. Next check the guard's first foot plant, then the approaching forearms in the wounded teammate lift.

95 covers two carriers in the snow, a fuel-yard sentry and a wounded Sniper on the cobbles. The control shots return to B00 and E05. Next look behind the lifted man during the turn, then check the cuff and smock from both sides.

94 follows the M00 fuel guard from the ground to the shoulder and back. Repeat with a fallen Sniper, then check B00 in the open and E05 under the roof. Next look at the wrist rotation during a blow, a restraint and the release.

93 returns under the roof in E05, to B00 for the fall, rise and loose rifle, then to M00 for the resting face during a drag. Follow the wrists and pelvis through a change of grip at the depot next.

92 follows the keeper and bridge switch in E05, the mirrored pack, handcuffs and two different conversations in B00, and the Green Beret at the M00 depot. Check ground contact, the hands on both sides of the pack and the man behind the gatehouse wall next.

91 covers the 31 maps in the mission selector, their key art, six portraits and both replay paths. Gameplay originals and the public page captures stay in `/workspace/graphics-proof/91-guide/`.

90 follows the Sapper on M00, M02 and E04, then the guard at M13 stone level and on M03 snow. Next check the hardest backward reaches and the guard entering close view.

89 returns to the M11 crater, then the M05 summit and M08 plateau, with matched Low views. Next compare the trap pan and the guard’s foot in snow, on dry paving and under cover.

87 follows the Spy in M11 from tactical through shoulder to eye level. Compare E07 headphones, an E08 night sentry and an M03 winter coat, then the Fold-width rear approach. Next inspect boots, chain and loose ground around the Sapper’s trap.

88 follows each Paris parapet at street level, backs out to tactical, then takes the launch below the four escape spans. The next rotation returns to the Spy and then the Sapper’s trap.

86 follows M11 in profile, from above and through zoom, E02 in the open and E06 beside the steps. Next put the Spy beside a guard, check the needle against skin and compare the guard’s reaction with the plunger.

85 compares M11 grenade, the E02 and E04 packs and the E06 stone. Go next to the full body in profile, a turn and a low throw next to a long gun.

84 compares the M13 trap and radio charge, the M12 Spy, the M16 Driver and the M15 lawn. Next inspect the Sapper's sleeve through release, the Green Beret's stone and the Spy's close approach.

83 follows the Sapper from an open grip in the snow to the steel under desert light, then to a crowded wall and the grass by the airfield. Next follow a guard approaching from outside the trap, a low planting view and the chain on recovery.

82 moves from the Sapper's M11 ignition to the Green Beret on M02, M06 and E04, then down to the snow at the M03 wall. Next inspect the Sapper at arm's length, a low control and retrieving equipment from a confined space.

81 alternates M11 face and grenade, E04 airfield wire and throws, M03 live panel, M02 tunic at contact and E08 collar at night. Go next to a ground device, switch, two hands working together and an interrupted order.

80 follow-up pairs the standing M02 and M11 returns with the E04 low approach and steep downward view. Move next to the Spy, knife, throws and wire.


80 moves from snow at standing height to grass at elbow height, then the desert. Compare the timer, radio aerial, wrist and shadow contact. Rotate to the Spy and Green Beret at the target's shoulder, then winter wire and airborne equipment.

77 rotates from M11 pistols, knife and canvas to M02 snow and E08 night equipment, then the optic against M15 and M16. Next review the trouser seat, knee folds and hem from the side and rear across crawl, standing, walking and stopping.

72 compares one more zoom from the shoulder in M02, M03, M11, M15, M16, E04, E06 and E08. Revisit the trigger wrist, receiver and palm at centre and both margins, and compare bark at the same eye height across biomes.

71 starts at the curb, looks across the bookshop, café and hotel, then follows a commando across the gutter. Next test low poses and prone contact across snow, desert, Paris and stone, then street lighting and lamp bases.

70 compares the Paris bookshop, bakery, butcher, kiosk, mansards and balconies against snow and desert buildings. Next compare material response and how the street meets the kerb.

69 compares the Valhalla guard in motion, the Green Beret, Sapper, Sniper, Spy, Driver, desert rifleman and officer. Move next to the Paris street, its shops, its roofline and the contact between footwear and paving.

68 follows Valhalla’s stone approaches, plank, ladder, bastion guards and comparison stairs in M06, M09 and M12. Next check e67’s cuffs and shoulder contacts in motion.

67 follows the No. 4 support wrist in M11, M02 and the Driver control in M16. Check packs, trousers and fallen kit next.

66 compares M11 plaster and vehicle paint, M02 timber and roofing, and the stonework in M15 and M21. Compare the Paris streets and the M03 snow at fold width. Continue with the M11 Driver’s smaller load and the M07 team during recovery.

65 compares the M16 canal, the M11 Driver and Sniper on sand and the M02 rifle on snow. Check M03 for unchanged loads. Next follow the M11 plateau rim, then the M16 first zoom and the M06 tread.

64 follows the M11 and M02 Sniper’s cuff, the M16 and M11 Driver’s hands and the M03 squad at tactical and shoulder distance. Next follow the weapon during a fall, then check the camera against plateau rims.

63 compares the M11 Driver’s case and weapon, M03 packs, M15 shoulder straps and the M02 recovery. Next follow the rifle hand through movement and the two slings through the fall. Then compare the boot sole and the craft at the waterline.

62 follows the M02 Sniper, M03 drop, M11 dry cuff, M15 Green Beret and M16 crew. Next check four packs in the run, attack and blast recovery, then the shape of the boots and the Sniper’s hands.

61 follows the M04 rods across the points, the wagon and shunter in E06 and the M07 slipway. Return to the M02 uniform and gaiters, a pack at ground level, and the wrist when rising with a rifle.

60 moves from the M04 outpost and siding to the M03 yard and eaves, E07 village and E06 inlet. Next compare M04 across the deck joint, the slip rails in M07 and the ferry span in E06.

59 follows the Sapper and Driver from tactical scale down to the waist, with snow, desert, woodland and a night control. 58 used the keyboard in M01, M03, M11 and M15. Next compare Grethe’s sling in both outfits, the upper pack attachments and rifle handoffs.

57 follows fingers past the Sapper’s pouch in M03, the Sniper and guard in M11, the tram uniform in Paris and Grethe’s bag in E08. Next watch the support elbow, the strap on the shoulder and the trigger wrist through the whole transfer.

55 tracks the approach to the glass in M09, a canal shot in M16, M04 reversals and the fingers on both rifles in M03, M11 and M15. Next follow the free hand past the hip through a crawl and check skin and eyes. Then test the eight M15 spans, a laden launch, quay lighting and reflection.

54 moves from the M09 gatehouse and M04 firs to the M13 drum, M16 parapet, M11 Sniper and winter sentry. Next follow the eye and stock from the side, measure finger shape, then compare the eight M15 spans, a laden launch passing beneath them, riverside lighting and reflection on the Seine.

53 covers the M09 guard, M16 canal sentry, M04 railway and M13 fuel target. Compare live and fixed cameras. Next rotate to hand and rifle contact, M15 bridge profiles and laden craft, then winter branches, grass and desert vegetation.

52 compares the M09 desert camp and M04 bridge on both cameras with the M13 harbour, M16 canal and the hands of eight characters. Next inspect impact and settling on a slope, a night approach, a close knife attack and a blast. Include the hat lining, trees, grass and the Seine bridge profile in later comparisons.

51 alternates M09 desert camp, M16 canal, M04 snow, M13 fuel, E08 tower and gun crew, the M14 beach, M20 launch pad and M11 cuffs. Next compare the rifle close to the eye with the tactical target, then hits on banks and the conifer, broadleaf and scrub canopies.

50 compares the M15 launch and bookstall at the quay, the M13 submarine, M07 sea ice, the E06 harbour and the M03 dam before and after a breach. Next switch to the Sniper from the desert, woodland and docks. Return to E06 floes and M07 transport after the camera tests.

49 covers M00 and M01 knife strikes, M03 winter issue, M07 MG legs, M11 prone Sniper, M15 conductor, Colonel, Spy and street patrol, and M16 Driver and rifle. Next rotate to the waterline and reflected buildings across ice, river and harbour, then the live Sniper lens.

48 follows the M03 rifleman and Sapper, M11 Sniper and Afrika guard, M15 street patrol, M07 pack and M16 rear view. Next inspect the knife from both sides and follow the issue straps over the shoulder into the prone pose.

47 follows the M07 smock, M15 sentry, M03 Spy, M11 goggles and M16 carried kit. Next check a moving pack, the Colonel’s uniform, hand placement on the rifle and knife contact in M00 and M01.

46 compares the M04 air drop, M08 racks, M07 mole, M18 lashings, M03 loft and M15 quay with the regional freight inventory. Next compare equipment fit and posture on the six specialists, guards and civilians with hands, weapons and headwear visible.

45 contrasts the M02 cabin stockade and defended camp, the M03 farm, the M08 gun terrace, the M17 gate, M20 kennel, M15 stonework and the E08 school. Next compare cargo, fuel drums, wagons, harbour stock and crate markings.

44 follows the E08 crossing through a planner stop, compares captions and manual pause on the M03 river and checks progression under free camera movement. Next inspect the M02 store fence, alpine rails, warm-climate yards and Paris boundaries. Then compare stacked crates, drums and casks before returning to actors.

43 covers the M03 shed and cupola, M01 guard post, M02 stores, M04 villa, M05 cable station, M07 harbour, E06 houses and E07 hotel. Next show solution progress in motion and compare weapon carry and contact between several characters.

42 follows the E08 shore, road, quay and Green Beret through the M12 west and alley stairs. Controls in M03, M08, M10 and M11. Next show the M03 shed and snow roof variations.

41 shows M08 and M10 approaches, boots and banks. Compare the M03 shed, M11 landing, M14 drift and E02, E04 and E08 in the local gallery `/workspace/graphics-proof/41-ramps/`. Follow the harbour route and the half-track wheels next.

40 covers the M01 Thompson, M11 rifle, M03 pack, M15 tools and M16 prone control. Local gallery `/workspace/graphics-proof/40-packs/`. Next show M08 from both sides of the ramp, the knife pair in snow and daylight, and the timing of a guided solution.

39 compares the M08 lorry and ravine, M11 switchback, M09 sand, M10 airfield and M12 quay. Next inspect backpacks through knife attacks, dune crests and sand in close-up, then M03 rocks, M04 HQ, the M05 valley, M07 coastal granite and E07 ridges. Keep the terrain silhouettes on all 31 maps open until checked in both directions.

38 covers the title portrait, four theatres, fold controls, campaign previews, settings and credits. Next compare M08 dunes and walls with M11 plateau, M09 yard, M10 ramp and M12 tracks.

37 follows the M03 rock toe to the M15 market, M11 compound and E02 sentries. Next compare the title, operation list and preferences on wide, folded and portrait displays. Return to the M08 ridges and M11 roads.

36 moves from the M04 crossing to M09 camp, M10 wheels and M20 troop compartment. Next compare vision cones on varied ground and cover, then the main menu and the M08/M11 terrain work. Retain the follow-ups for rock, beaches, foliage, characters, barrels, intact armour and watercraft.


29 resumes after the road fleet. Review the dam, Maradah, Paris, canal, training and lights-out waterfront, then both widths for the full roster. Next compare the burnt Panzer II, III and IV families, including both placed wrecks and combat losses. Revisit M08 and M11 terrain after armour.

34 compares the road by the M16 canal, the M07 lorry in snow, a desert radiator, the M10 light car and the M19 jeep. Return to M08 and M11 for trench edges and exposed rock. Carry the controls into the other biomes. Alternate these with armour, boats, barrels, the Paris garden, and characters in the pending collar and glasses review.

33 follows the four Paris banks in motion. Keep the other missions as shoreline controls. Next compare the M16 roadside wrecks and the fleet, the sergeant's park, collars and eyewear. Across M08, M11 and the other regions, rotate to relief, cliffs, boulders, beaches, vegetation, flowers and barrels.

32 compares the untitled notebook across the Seine, M01 and Black Rain, with the full 31-map atlas. Next check the reported riverbank in motion and the park at tree level. Continue posing the driver, Colonel and disguised Spy in side light.

31 follows the market walker, bookstalls and riverbank anglers. 30 featured the driver, the disguised Spy, the Colonel and NCO uniforms in three settings. Check the Paris park and trees against the reported sergeant view and the notebook alongside the same streets. Keep the clothing defects in the comparisons.

28 opens with the Afrika crew. It compares the Spy in both costumes, Paris guests, Sniper stance changes and the woodland Driver. Next inspect headwear, the eye corners, the mouth during speech and the shoulder of the tram driver's coat. Rotate to the mission briefing layouts and the fuel, smoke and ruin cases with a night and a harbour view.

27 begins with desert faces and a smock, snow shoulder, Paris cap, woodland jacket and tactical control. Next show the collar failures alongside equipment and an enemy in motion. The fire sequence starts at M11 and M13, followed by a night vehicle, a barrel, scorched ground and snow. Then rotate to facades, street level, vegetation and a moving vehicle. A mission staged for character lighting still needs its in-game asset review.
