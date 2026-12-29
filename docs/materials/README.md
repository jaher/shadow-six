# Material sources and packing

## Rebuild the field detail

From the repository root, in a Python environment with NumPy, SciPy and Pillow (including lossless WebP), run

```sh
python3 docs/materials/derive.py --inspect /tmp/field-proof
```

The December bake used Python 3.11, NumPy 1.24.2, SciPy 1.14.1 and Pillow 9.4.0. Use `--out /tmp/field-grain.webp` to verify without writing the tracked tile. The tool verifies the original digests and the decoded packed channels. Encoder versions may change the byte stream. Neither the original scans nor the inspection outputs are runtime downloads.

## Originals

The PNGs in [sources](sources/) came from Higgsfield MCP. Each adjacent JSON records the exact prompt, model, UTC job creation time, bytes, SHA-256 and credit charge. Auto selected `nano_banana_3`. No customer identifiers, media URLs or sign-in data are needed. These are generated references subject to the [Higgsfield terms for generated content](https://higgsfield.ai/creator-hub/help-center/account/who-owns-my-generations-and-can-i-use-them-commercially). No CC0 claim is made.

| Set | Original | Physical span | Use | Paid once |
| --- | --- | ---: | --- | ---: |
| Pilot | [Limestone](sources/limestone.json) | 1 m | Limestone relief study, pending Paris test | 0.5 |
| 27 | [Skin](sources/skin.json) | 85 mm | Pore field and capillary tint | 0.5 |
| 27 | [Hair](sources/hair.json) | 55 mm | Longitudinal fibre contrast and sheen | 0.5 |
| 27 | [Wool](sources/wool.json) | 120 mm | Serge thread relief | 0.5 |

The full-resolution inspection files are estimated albedo, height, tangent-space normal and linear AO/roughness/metalness (ARM). The normal convention is positive Y up the image. Raking light is only a diagnostic. These are derived maps. A single reference cannot measure relief, roughness or subsurface scattering directly.

## How the tile travels with the body

The raw limestone cut had approximately 1.43 and 1.42 times the mean neighbouring RGB step at its X and Y wraps. Cross-fading aligned quadrants also repeated fossil shapes. The current bake blends nine translated, independently centred windows. It conserves high-band variance separately so the join stays sharp. Generated limestone is still excluded from the Paris material until the building and roof study.

For the field scans, broad colour gradients are filtered out, the high-frequency field is area filtered to 256 pixels, and all channels are centred near 0.5. The actor's existing sRGB atlas supplies identity, complexion and dye. One ungamma-corrected RGBA WebP carries hair in R, serge in G, pore height in B and perfusion in A. Alpha stays away from zero. The mip tail approaches neutral instead of changing the skin tone with distance. The shared tile uses 239,370 bytes on disk and 349,524 bytes for a full RGBA8 mip chain.

The shader blends three projections of the undeformed surface, then computes the gradient of the combined height in the deformed frame. The same signal controls pigment modulation, occlusion in pores, fibre scattering and roughness. There is no mirrored tangent seam at the shirt panels or the skull. The hair projections follow the comb instead of the clothing axes. Approximate input densities are 4,655 samples/m on hair, 3,012 on skin and 2,133 on serge before filtering. Over the tile boundary, the mean absolute step divided by the interior step was 0.91–1.13 across all channels and both axes. Motion and lighting still need visual review at the actual game resolution.

### Rebuild the head studies

Run the following in the same Python environment. The inspector writes a diagnostic albedo, normal and roughness preview for each sitter.

```sh
python3 docs/materials/portraits.py --out /tmp/faces.webp --inspect /tmp/face-proof
cmp /tmp/faces.webp assets/characters/tex/faces.webp
```

These are original synthetic face studies. The [Higgsfield records](sources/) pair each 1,536 px input with its exact prompt, UTC date, model, credit charge, byte length and digest. Four earlier treatments with graphic framing or exaggerated features were rejected. Their [records](rejected-portraits.json) preserve the prompts, costs and digests. The rejected images stay in the local proof gallery.

Read the atlas row by row from the top. Fields correspond to a frontal patch 168 × 200 mm across a reference face, about 1,524 × 1,280 samples per metre before individual fitting. The finer pore and hair fields use the shared material above.

| Row | Left | Centre left | Centre right | Right |
| --- | --- | --- | --- | --- |
| 1 | [Marten](sources/marten.json) | [Heath](sources/heath.json) | [Miles](sources/miles.json) | [Birch](sources/birch.json) |
| 2 | [Tino](sources/tino.json) | [Walker](sources/walker.json) | [Miner](sources/miner.json) | [Sailor](sources/sailor.json) |
| 3 | [Sand](sources/sand.json) | [Radio](sources/radio.json) | [Sentry](sources/sentry.json) | [Veteran](sources/veteran.json) |

The bake registers the eyes, nose, lip cleft and chin independently. It suppresses the eyes and mouth interior and removes broad illumination from log colour. R carries local pigment, G the red to green difference and B short-range relief. All three are linear data centred on 128. The shader reconstructs relative colour, height gradients and roughness on the original skin. The relief is an estimate from image contrast. No inferred facial displacement changes gameplay geometry. The chart fades into neutral margins before its filtered footprint reaches another cell.

`faces.webp` is a lossless 347,404-byte WebP. The decoded 1,024 × 768 RGBA8 allocation including mipmaps is about 4 MiB. The runtime reads only that chart. The twelve originals and the Python tools stay outside the web build.

### Source requests in priority order

For a repeatable material, append the common instruction below to the material description. Store a new record instead of overwriting an existing input.

> Seamless tileable photorealistic PBR albedo. Flat orthographic texture scan, edge to edge, uniform neutral diffuse cross-polarised light. No perspective, baked shadows, highlights, AO, gradients, objects, writing, logos, text or watermark. Match all four edges without mirroring.

| Study | Description | Check before adoption |
| --- | --- | --- |
| Face and hands | Anonymous adult skin, outdoor weathering, sparse fine hairs, subtle knuckle and tendon creases, 90 mm | Do not emboss veins or scars |
| Equipment | Period field webbing, a 120 mm square of faded khaki cotton with vertical warp, small broken fibres and irregular pale yarn | Align warp on straps |
| Boots | A 150 mm square of dark oiled boot leather, pores, short scuffs, fine flex creases, restrained polish | Flex with ankle |
| Roof | Paris blue-grey rolled zinc, 1 m, vertical rolling marks and scattered oxide clouds, no standing seams | Seams follow the roof mesh |
| Street | Two metres of worn granite setts in staggered horizontal courses with narrow dark mortar joints | Wrap bond across both axes |
| Ground | One metre of mixed olive grass and small clover, straw tips and a few narrow earth gaps | Keep transitions into loam continuous |
| Soil | A square metre of compacted brown loam, clay, damp grains and small stone aggregate | Blend with grass and path |
| Vehicles | A 42 cm square of worn olive enamel over steel with small bare chips and traces of rust | Only exposed metal conducts |
| Crates | Vertical weathered pine grain over 60 cm, subtle pores and fine checks, no plank boundaries | Follow plank cut |

Use isolated reference studies for eyes, head and hand anatomy, leaf silhouettes, fire and smoke. A tiled human face or a repeating flame silhouette would impose the wrong geometry. For foliage request a natural branch of small backlit-free leaves on a neutral matte, no connected background, no hard shadow. For flame use a pure black matte and for soot smoke a white one. Keep the complete silhouette clear of all four borders. Extract and inspect opacity before applying any lighting.

### Seine retaining wall and coping

Rebuild with `python3 docs/materials/quay.py --inspect /tmp/quay`. The two original Higgsfield scans, [granite](sources/seine-granite.json) and [ashlar](sources/seine-coursed.json), stay out of the site build. The six runtime files total 599,208 bytes. Both tile in metric coordinates along the bank. The coping uses 512 samples per 0.95 m and the wall uses 768 per 1.60 m. These pitches suit the block depths and the eight courses in the scan. Align the bed joint to the repeat before removing the residual brightness step. Check both wrapped axes in the inspection sheets, especially the staggered mortar across the left and right edges.

Relief is an estimate based on local mineral grain, pits and the deeper joints. Derive tangent normals from filtered height with physical spacing. Import only diffuse colour as sRGB. The linear half-size ARM shares occlusion and roughness with blue at zero for stone. Wetting and discolouration follow the river height in the material. Keep the stone grain fixed to the blocks when changing course depth or turning a corner.

### Burnt steel and paint

Run `python3 docs/materials/oxide.py --inspect /tmp/oxide`. The recipe checks the original source hashes through `derive.py`. All seven inputs below come from Higgsfield. Each JSON file records the model, prompt, timestamp, credits, original byte count and SHA-256. Its sibling PNG is the original file. Only three derived maps enter the game.

- [Enamel](sources/paint.json), [worn steel](sources/steel.json) and [iron oxide](sources/rust.json) supply paint colour, exposed metal and corrosion.
- [Blistered paint](sources/blister.json) and [carbon](sources/soot.json) locate the broken paint edges, dull soot and pits. Tone and grain are used to estimate relief and roughness. There is no measured depth or gloss in a colour photograph.
- [Traction](sources/ambre-shell.json) and [Horch](sources/horch-shell.json) are shape and colour studies. Check all dimensions against the game's rigs. Neither generated study is a blueprint.

The diffuse colour and normal tiles are 512² over 63 cm, about 813 texels per metre. Packed linear occlusion, roughness and metalness share one 256² tile. Only the diffuse map is sRGB. The geometry registers position in the vehicle's rest frame before the doors, axles or hull move. Surface gradients from the three projections perturb one view-space normal. Use the unposed derivatives for mip choice, with the relief fading from 9 to 43 mm per pixel. Colour and material channels remain at distance. GPU compression uses the engine's device selection.

These WebPs total 185,076 bytes. In a fresh output directory the mean absolute errors after decoding were 4.49, 2.99 and 8.62 respectively on the 0–255 scale. Check the recessed parts of the wheels and plate at oblique angles on a physical handset before closing this review.

## Mission loading illustrations

The [31 dispatches](dispatch/pages.tsv) have individual sources, prompts, timestamps and Higgsfield receipts in `dispatch/<id>.json`. The accompanying WebP is the source master, encoded once from the original PNG using libwebp quality 93 with compression level 6 and yuv420p. Retain the original PNGs separately in the local `29-dispatch/sources` gallery. The 39,622,934 bytes of masters stay outside the web build. Repack all pages or specify one or more mission IDs after the command.

```sh
node tools/ui/dispatch.mjs --out=/tmp/dispatch-test
diff -qr /tmp/dispatch-test assets/ui/loading
```

Set `FFMPEG` to an ffmpeg executable with libwebp if required. Scaling preserves aspect and crops to the central 1260 × 1000. The packer bounds high-frequency grain in busy foliage to keep quality at 65 or above. Encoder versions can change the exact bytes. Only the selected operation requests an illustration. Theatre stills and the drawn Europe chart remain available if decoding fails. The older engine still baker now writes its mission studies to its raw directory to protect the illustrations.

### Heat damage on armoured vehicles

Run `python3 docs/materials/armour.py --inspect /tmp/plate` with the same dependencies as `oxide.py`. Compare a new directory from `--out` against `assets/textures/fleet/scale_*.webp`. Only three derived tiles go to the web build. The six originals each have an adjacent JSON receipt with the prompt, date, model, original byte count, hash and charge.

- Higgsfield studies of [light](sources/light-hull.json), [medium](sources/medium-hull.json) and [long-barrelled](sources/long-hull.json) tanks and a [half-track](sources/half-hull.json) inform the shape of a thrown track, burnt paint, hatch silhouette and empty fittings. The hulls, running gear spacing, barrels and contact frames follow the existing game rigs. Generated mechanical details are unreliable as measurements.
- The [enamel](sources/chalk-hull.json) and [heat scale](sources/carbon-hull.json) supply the two fields. Use chroma to separate surviving paint from exposed steel and suppress broad lighting. Estimate height from pits, thin flakes and their raised margins. That same height produces normal and crevice occlusion. Roughness and metal fraction respond to the enamel boundary. These are estimates from colour.
- Use a 92 cm repeat over the rest pose with three plane projections and explicit derivatives. The diffuse (sRGB, 44,802 bytes) and normal (linear, 89,242 bytes) tiles are 512², about 557 texels per metre. Occlusion, roughness and metal fraction (linear RGB, 12,854 bytes) share a 256² tile. Only abrasion and heat are painted onto the actual damage geometry. Lower frequency deposits are shared with the vehicle detail texture. Verify seams at the cupola lip, near the drive wheel and around the torn plate.

## Desert hardpan and jointed beds

Rebuild using the same Python environment as the field detail. Inspect the relief under a low light before comparing it on a mission.

```sh
python3 docs/materials/desert.py --inspect /tmp/desert-proof
```

| Material | Higgsfield inputs | Tiles | Data |
| --- | --- | --- | --- |
| Ground and roads | [Windblown sand](sources/erg.json), [gravel](sources/lag.json), [traffic](sources/yard.json), [broken shale](sources/wadi.json) | 3 m, 341 albedo pixels/m | Subtract the repeated silt pattern. Add world-space deposits. Derive height from inclusions, grains and flakes. |
| Escarpments and the M08 wadi | [Beds](sources/ledge.json), [joints](sources/joint.json) | 4 m, 256 albedo pixels/m | Use the beds for the rock matrix only. Use a periodic minimum-error cut around the fractures in the second scan. |

The four earlier images cost one credit together. The two additional images were included. Each JSON has the job time, prompt, source byte count, hash and actual charge.

The PNGs stay here. The game uses six WebPs under `assets/textures/desert` totalling 926,626 bytes. The colour maps are 1,024² sRGB, normals 512² linear, packed ARM 256² lossless linear. Blue stays zero on both mineral surfaces. The renderer can compress on upload. The low plain keeps its existing splat layers, trail data and wetness. It reads extra albedo and normal detail from the gravel, and from the beds on the carved wadi only. Raised surfaces use all three maps. The texture keys and materials follow mission cache lifetime.

These are synthesized estimates of physical properties. The generated studies, height images and in-game results are separate. See the [31-map survey](ground.tsv) and [visual review](../asset-ledger.md#desert-ground--pass-39).

## Snow on pitched roofs

The weathering comes from four original Higgsfield studies. [Wind crust](sources/wind-crust.json) supplies the surface scan. Compare [the thaw](sources/roof-thaw.json), [an eave](sources/gable-drift.json) and [the wind-loaded side](sources/wind-slab.json) for the profile, folds and size of the overhang relative to the timber fascia. All four were included. Each record links the source file, model, date, prompt and digest.

Run `python3 -B docs/materials/crust.py` in the same environment as the field maps. Isolate local contrast on a periodic tile before estimating a small height field from the ice pellets. Treat pits and refrozen patches consistently across the colour, relief and data maps. These are estimates from the scan. They carry no chimney or sky shadows.

| Map in `assets/textures/snow/` | Pixels | Encoding | Bytes |
| --- | --- | --- | ---: |
| crust_diff.webp | 512 × 512 | sRGB | 40,708 |
| crust_nor.webp | 512 × 512 | Tangent normal, linear, lossless WebP after signed quantisation | 310,444 |
| crust_arm.webp | 256 × 256 | AO in red and roughness in green, linear, lossless WebP after quantisation | 33,982 |

One repeat spans 1.2 local metres on the pitch, about 427 colour and normal samples per metre before building scale. Unroll the arch on the Nissen huts and give the return around the eaves its own UV length. Three maps are shared. Runtime cost is 385,134 transfer bytes before GPU transcoding. Authoring PNGs stay outside the site.

See [the roof census](winter-roofs.tsv). The counts refer to individual library groups in the scene graph, including art-only harbour houses. E07 hides seven proxies. Its second set of rows counts the independent pitched roofs over the actual hotel and village. Do not add the two counts. A dash means no direct observation in that census. Read each stem as `~/placement-audit-screenshots/snow43/<stem>-{before,final}.png`. For the source-to-render sequence and rejected attempts see `/workspace/graphics-proof/43-eaves/` on the capture machine.

## Field fences and railings

The [31-map census](fences.tsv) counts authored fence records including wire atop other structures. The centreline column measures the resolved polyline runs after clipping for doors and neighboring solids. It omits pens and custom railings without resolved lines. The placement list retains the longer authored measurements. The wire column lists generated parts. A wall and the wire above it can appear in both columns. The [placement list](fence-settings.tsv) gives the coordinates, nearest structure, setting and finish of each record. Proximity alone can be misleading. M02 has log houses on one side of the river and a fortified enclosure on the other. In M03 there are cabins **inside** the military compound.

The final column of the census lists views in the local gallery under `sentry45-checked/<map>-<view>-{before,final}.png`, using lower-case map IDs. M01, M12 and E06 have no independent ground fence and serve as controls. Keep building parapets, balcony hardware, vehicle handholds and platform rails separate.

Use the dependencies above and run each generator from the repository root.

| Generator | Higgsfield source and purpose |
| --- | --- |
| `python3 -B docs/materials/split_timber.py` | Bend [greyed Scots pine](sources/split-timber.json) and [sawn fir](sources/timber.json) together around the knots, carrying the same fibres through all channels. |
| `python3 -B docs/materials/picket_iron.py` | Mix [steel](sources/steel.json) and [rust](sources/rust.json) for the oxides and exposed metal on brackets, straps, poles and defensive obstacles. |
| `python3 -B docs/materials/precast.py` | Sample [porous concrete](sources/precast.json) for post seats on military mesh. |

The [winter fence](sources/wire-fence.json), [cabin yard](sources/rural-paling.json), [barracks](sources/stockade.json) and [steel perimeter](sources/steel-perimeter.json) are construction references. The [limestone study](sources/limestone.json) also informed the turned stonework. The split timber and concrete scans and four new construction studies cost 0 credits. Balance before and after was 976.33. The 0.5 credits each for fir and rust are historical costs, with no new charge for reuse.

| Field set | Repeat in metres | Colour | Tangent normals | AO, roughness, metal | Runtime bytes |
| --- | ---: | --- | --- | --- | ---: |
| split | 0.88 | 512², 72,746 | 512², 148,520 | 256², 20,940 | 242,206 |
| picket | 0.30 | 256², 18,674 | 256², 34,406 | 256², 41,206 | 94,286 |
| footing | 0.60 | 256², 18,268 | 256², 61,034 | 256², 25,634 | 104,936 |

Use sRGB for colour and linear data for the other two maps. Keep zero metalness on wood and concrete. Vary oxidation, roughness and exposed metal together on the fasteners and poles. Run grain along each member, vary its origin between posts and hold it fixed in object space. Turned stone uses arc length for V and a compromise circumference between the shaft and the widest moulding for U. The nine shared WebPs take 441,428 bytes on disk and about 5 MiB with full RGBA8 mip chains before GPU compression.

### Hands and the No. 4 • pass 52

The files under `sources/` for `hand-contact52` (pose only), `knuckle`, `walnut52` and `bluing52` are original Higgsfield studies with adjacent JSON receipts. Each was included in the plan. Account balance stayed at 976.33 credits. No face, cast albedo or background from a study is projected onto a soldier.

From the project root, reproduce the two shared linear, lossless 256² WebPs and check the indexed hands and rifle with the commands below. The optional inspection sets are for comparing signals outside the build.

```sh
python3 docs/materials/derive-hand.py --inspect /tmp/hand-field
python3 docs/materials/derive-armoury.py --inspect /tmp/weapon-field
node tools/art/bake-sight-hands.mjs --check
```

| File | Signals and use | Bytes |
| --- | --- | ---: |
| `knuckle.webp` | Red gives skin relief, green creases and blue the shift in skin tone. Sample a 46 mm patch in rest space and perturb normal, roughness and diffuse response together. | 93,176 |
| `armoury.webp` | Red gives walnut grain, green open pores, blue bluing and alpha small cuts through the oxide. Vary grain scale along the furniture. Retain dielectric wood and metal parts. | 116,368 |
| `sight-hands.glb` | The same No. 4 and the issued Sniper hands, posed in the weapon frame with sleeve cuffs. Store local occlusion from 32 hemisphere directions. Bake with `node tools/art/bake-sight-hands.mjs`. | 254,763 |

The maps take about 0.67 MiB together if expanded to RGBA8 including mipmaps. The packed hands and rifle have 20,712 and 60,380 triangles respectively. Their maximum position errors are 0.008 and 0.016 mm. The live optical surface is separate.

## Pass 53 · small impacts

[sources/lint53.json](sources/lint53.json) records the prompt, model, date, bytes and SHA-256 for the [wool reference](sources/lint53.png). This original Higgsfield study on the included plan cost 0 credits (976.33 before and after). Reuse the existing copper and smoke studies for the wake and steel. The reference helps set the size, contrast and brief outward motion of lint around a button. There is no added runtime map or atlas. The game builds the effect from the visible surface normal, existing particle pool and tracer shader. The full-resolution reference stays with the art records and outside the shipped game.

## Pass 54 · Rifle stock, hand fit and sight line

[Walnut inlet study](sources/inlet54.png) · [Higgsfield provenance and prompt](sources/inlet54.json). The included generation cost 0 credits, with 976.33 before and after. The reference guided the taper behind the receiver and the finish on the comb. The generated hand has unreliable finger placement. The game uses its own animated hands and derives both close and field grips from a common surface. Rebuild with `node tools/art/bake-sight-hands.mjs` and `node tools/art/bake-field-grip.mjs`, or pass `--check` to verify both files. The M09 hinged gate reuses the existing steel perimeter and wire studies. Only the hand geometry and the compressed grip data ship with the game.

## Pass 55 · grip study

The [support hand](sources/palm55.png) shows how the little finger bends short of the others and how the first knuckles fan out under a wooden rail. Use it to judge spacing, nail direction and pad contact. Its thumb and wrist are weak anatomical references. Keep the rig's measured bone lengths. [Source record](sources/palm55.json) includes the prompt, date, model and file digest. Higgsfield generated this included study for 0 credits. Balance before and after was 976.33. Only the fitted geometry travels to the game.

The [fingernail close-up](sources/unguis55.png) shows a curved bed, soft lunula, ridges, a much thinner free edge and dirt below it. Compare the thumbnail orientation against a live grip as well. The [record](sources/unguis55.json) identifies the second Higgsfield study. It also cost 0 credits on the included plan, with the balance unchanged at 976.33. The runtime uses shared material code and anatomical coordinates. Neither reference image goes into the web build.

## Pass 57 · resting hand

The [back and palm study](sources/relax56.png) informed the spacing of the fingertips when the hand is empty. Start with a long index finger, progressively curl the other three and relax the thumb. Keep the lengths and motion of the rig. The [record](sources/relax56.json) includes the prompt, model, timestamp, size and digest. This included Higgsfield generation cost 0 credits, with 976.33 before and after. The game needs no new texture or mesh for the pose.

## Pass 61 · Winter railways

Use the [rail survey](rail-control.tsv) to locate the controls. Distances are metres. Head heights refer to the old rail, and the materials column records the original assignments. The three photographs below are Higgsfield studies made for this project. Prompts, bytes, model, dates and digests are in the linked receipts. All three ran on the included plan. The credit counter stayed at 976.33.

- [Snow in the bed](sources/winter-track.png) and [receipt](sources/winter-track.json) informed the narrow rubbed running band, gaps beneath the flange, stained ties and low powder between sleepers. Reuse the existing rail and timber scans and the same crust as the roofs.
- [Freight wheel](sources/winter-wheel.png) and [receipt](sources/winter-wheel.json) informed the flange, recessed dish, axlebox, spring hanger and the beam under the brown planked van.
- [Dockyard engine](sources/winter-shunter.png) and [receipt](sources/winter-shunter.json) informed the saddle, smokebox dogs, lamp brackets, worn side tanks, water hatches and hanging hoses. Keep the short wheelbase and the authored berth. The engine is a local yard design, not a reconstruction of a specific numbered vehicle.

## Pass 62 · Field uniforms

Use the [anklet](sources/field-gaiter.png) and [smock](sources/field-smock.png) as construction references. The [anklet receipt](sources/field-gaiter.json) and [smock receipt](sources/field-smock.json) record the two Higgsfield jobs with their prompts and checksums. Both ran on the included plan, 0 credits charged. The balance stayed at 976.33. These files stay outside the web build.

- Let the wool gather over the stiff webbing and compress at the opening. Tuck the tongue behind the lower edge through the crawl.
- Follow the rear seam, doubled hem and muted green, lichen and umber strokes. Retain the working vent and the front contact point in prone. The brush marks and stitch relief use the existing fibre map and coordinates on the undeformed coat.

## Pass 63 · Pack and sling

The [ground study](sources/haversack-rest.png) and its [Higgsfield receipt](sources/haversack-rest.json) show the compressed roll, curved shoulder strap and sling tension as the wearer gets up. Reuse the [field kit](sources/service-kit.png) and [engineers](sources/engineers.png) for the stowed gear. The new image is a construction reference only. The original 2,155,930 bytes stay outside the web build. One included study, 0 credits charged, balance unchanged at 976.33.

Curve the folded braces over the inside of the pack and bury the ends under the smock. Give the sides and ends room in the existing fabric coordinates. Keep the rifle seated on its own sling through the rise.

## Pass 64 · Taking the weight of the rifle

Study the [prone wrist and wool](sources/prone-sleeve.png) and the [hand behind the Thompson foregrip](sources/vertical-foregrip.png). The [wool receipt](sources/prone-sleeve.json) and [grip receipt](sources/vertical-foregrip.json) record two included Higgsfield generations totalling 3,958,338 bytes and zero credits. Both stay in the reference library. Reuse the [field sling](sources/field-sling.png) and [wool](sources/wool.png).

Follow the line from the forearm to the knuckles on both sides. Let the wrist turn inside the looser sleeve. The folded lip picks up light along the stitching and the deeper wool creases change as the elbow bends. Shape the two pieces of walnut around the pads and keep the thumb behind the front grip when the elbow stretches forward. The drum, trigger guard and both hands have independent surfaces. Use the posed mesh to test their contact.
