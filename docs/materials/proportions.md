# Head proportions and fitted helmets

[Measurements by model](proportions.tsv) supplement the [character register](people.tsv) and [earlier headgear measurements](headgear.tsv). The manifest contains 120 human rigs and ten animals. The Spy's live outfit switch uses the `spy_disguise` pattern. Inspect both outfits during movement.

## What changed

The enemy exporter varies stature, head width and head height independently. A second random scale on each instance widened the extremes. Fit the head bone from its own jaw, crown and temples, leaving the pivot and individual features in place. Keep a smaller seeded variation. This applies to the 99 enemy rigs. The nine commandos and twelve guests keep their original head scale.

Use one silhouette at all distances for 71 steel helmets, one tropical helmet, thirteen peaked enemy caps and the farmhand's flat cap. The merged LOD1 and LOD2 meshes used the old officer cap even after the close model had been refitted. The tactical draw now includes the fitted shell and its colour. The folded rim, split pins, vents and two sets of dust goggles use more geometry at portrait range. The helmet material uses the existing fibre texture. No new textures ship with this pass.

An earlier trial moved the muzzle clear of the helmet and pushed the receiver into the upper arm. Carry the long gun diagonally with the magazine facing out. Let the stock follow the coat and pouches as the spine turns. Sample the uncluttered bind pose once per template and apply those samples to the current wearer’s skeleton. This also prevents one guard moving the rifle on another guard sharing his model. Soldiers assigned the random hands-behind-back idle fold their arms in front when their gun is slung. Keep authored idles such as Schleper’s clasped hands.

In prone rifle poses the old gaze pointed about 24 degrees below the barrel. Raise the neck and lean off the high MP40 receiver. Apply the rotation once to the template's fitted animation track so the mixer blends the movement. The elbows, grips and weapons retain their authored tracks.

## Reproduce

Run from the project root with the project's Node version.

```sh
node tools/characters/measure-heads.mjs > docs/materials/proportions.tsv
node tools/characters/measure-heads.mjs rifleman_v19 mg_v04 trooper_v00 afrika_v11 officer_v01
node tests/unit/run.mjs sling-fit
node tests/unit/run.mjs spectacles
node tests/unit/run.mjs coat-tail
LID_FIT_ALL=1 LIP_FIT_ALL=1 node tests/unit/run.mjs portrait-form
HEAD_POSE_SAMPLES=24 SLING_POSE_SAMPLES=24 node tests/unit/run.mjs head-fit
```

The dimensions use millimetres in the rig frame. Raw columns use the authored skin. Fitted columns include a reproducible per-model instance variation with mission seed `cast` and spawn seed equal to the rig ID. Omit the object-wide height and width transforms so the same garment can be compared across maps. A live spawn can differ.

- **Heads** divides the sole-to-crown height by the chin-to-crown height. Locate the chin on the skin within 22 mm of the facial centreline, forward of the neck. The diver includes his hood.
- **Temple** doubles the largest skin half-width above the ears. **Neck** measures a transverse slice at the upper neck joint. On a tilted jaw this slice can include the jawline.
- **LOD2, LOD1, LOD0 and Close** give the width of the visible headgear, including the actual merged draw. **Shoulders** measures the skinned deltoids along the shoulder axis in idle.
- **Samples** covers six phases each of idle, walk, run, crouch, crawl, climb, aim, stab, reload, fall and recovery through each rig's animation controller. **JawDelta** records the largest change in crown-to-chin distance in the moving rig. Some jaw vertices also carry neck weights. This measurement can catch a stretch that a rigid bone measurement would miss.
- **Review** flags body proportions outside 6.8–8.1 heads, a brim over 55% of clothed shoulder width, a change of more than 5 mm between the distant and close widths, or jaw movement above 10 mm. These are visual review cues. They do not define human proportions or certify appearance.

The separate weapon check uses 92 armed rigs, 18 requested clips and 24 phases per clip. At each phase it checks finite bone and mesh transforms and tests visible weapons against the helmet triangles. It tests both fitted meshes where applicable. It resets the previous carry transition before sampling each clip. The clothing check compares the stowed weapon against the skinned body, including sleeves, belt kit and legs. It uses 74 long-gun wearers, seven clips and 24 points in each clip. Review the transitions separately in motion, especially how the stock clears the elbow when drawing and dropping the weapon.

## Review queue

| Measurement on the fixed cast | Earlier runtime | Fitted runtime |
| --- | ---: | ---: |
| Enemy stature in heads | 5.92–9.52 | 6.88–7.99 |
| Enemy rigs outside the review band | 39 | 0 |
| Mean steel shell width | 266 mm | 240 mm |
| Width changes over 5 mm across zoom | 13 | 0 |
| `officer_v01` tactical / close | 281 / 188 mm | 195 / 196 mm |
| `trooper_v00` tactical / close | 306 / 306 mm | 254 / 254 mm |
| `afrika_v11` tactical / close | 310 / 310 mm | 268 / 268 mm |

Start visual inspection with M03 e10 and M16 e3 (`rifleman_v19`), M07 g22 (`mg_v04`), M15 e5 (`sentry_v03`) and M11 e1 (`afrika_v11`). Include the two tropical steel shells with goggles, `afrika_v02` and `afrika_v04`. Check the rim in profile and against the collar during a run, aim and fall. The factory steel shell has no deployed chin strap. The Green Beret's tall build and Tonino's shorter stature still warrant comparison with their team. The largest remaining jaw measurement change is on `rifleman_v00` at 12.62 mm. Review the lower jaw against the collar when the head turns. The numerical tests cannot establish photorealism.

## Long gun fit

The Sniper and the Marine had a second fixed shoulder turn applied on top of the authored shooting pose. Aiming at eye level twisted the head by about 79 degrees relative to the neck on the Sniper. His eye was 27 mm high on the knee. Set the shoulder from the existing clavicle line, then solve the eye and neck as a pair. Leave the original aim direction and shot events alone. The support wrist slides toward the breech when reach runs out. The close fingers now follow that same patch of wood.

| Measurement | Earlier runtime | Shoulder fit |
| --- | ---: | ---: |
| Sniper crown to chin change | 14.92 mm | 6.46 mm |
| Marine crown to chin change | 10.89 mm | 3.06 mm |
| Sniper neck to head rotation during kneeling aim, −22° to +22° | 29°–80° | 31°–32° |
| Sniper peak step on leaving a −22° aim at 60 Hz | 26° | under 4° |

Use `SHOULDER_HZ=120 node tests/unit/run.mjs cheek-weld` for a dense draw and return test. Check both directions on each side of a slope. A trial with a straight reach clipped the barrel across the face. A later trial left a wrist on the old forward grip, stretching the sleeve as the hand moved back. The final test checks the hand shader targets and the skinned sleeve. It allows stock contact on the shooting shoulder and the hands gripping the weapon. The tactical scope is 10 mm lower than the near optic. The head follows the near optic at both distances to keep its pose steady through the change. The prone grips use the separate path checked below.

## At shoulder distance

- Fit each lid to its eye and transfer the closing motion to the crease. The 120 human bind meshes had 11,544 local normal reversals over the blink samples. The revised folds had zero. Eye-to-lid seams can still meet and the corners can look too dark. For speech, use the opposing upper and lower lip slopes to find the mouth on a short head. Check the Sniper's and Sapper's jawlines in particular.
- On ten bespectacled rigs, keep the original eyes, replace the stub frames and fit the wire to the temples. Fit each pad to the bridge in the shape of the pad, reserving space for the upper and lower tips. A second body for the Spy's live disguise wears the same glasses. One skinned draw for the mount and one for the lenses, only at portrait range. The fit test checks the sculpted bind surface, excluding the smaller shader offsets. Hair, hinge and hat clearances still need inspection.
- The Colonel and 13 uniformed moustaches use the same fibre treatment as the Sapper. Turn the hair down at the corners, anchor the root to the upper lip and vary the silver content. Look at the older men's side views, where the hair has little thickness. The Colonel's torn collar remains visible.
- All 17 long and short coats had an inward facing shell only 4 mm inside the outer wool. Surface displacement could push one through the other. Keep the two-sided outer mesh, tuck it into the tunic and skin the hem to both upper and lower legs. Sample the correction through the animation. In 816 posed tests, potential leg breakthroughs below the tuck and above the hem fell from 28,340 samples to 554. The eight winter smocks went to zero. The worst nearest-surface bound increased in walk (61 to 108 mm) and death (149 to 155 mm). Inspect the left and right sides of sentry 03 and Schleper as well as crawling and running knees. These bounds flag poses for review and do not measure visible penetration depth.
- Cache the last two fitted meshes in system memory so repeated zooms can reuse them. The live meshes retain their own skeleton, clock and outfit. On the last detach release the graphics resources. Switching missions clears the fit cache. The first close view still has to fit each body.

## Stance, sling and collar checks

The rising pose moved too far per frame when the character pushed off the knee. Redistribute the motion within the authored duration and evaluate foot support between keys. Across 120 human rigs the two fitted tracks together use 3,804,612 bytes of key data, up from 2,676,000 bytes if the entire roster is loaded. This is CPU track storage. No atlas or animation download is required. The static actor dimensions above include the latest fits.

- `KNIFE_SWEEP=all node tests/unit/run.mjs knife-clearance` checks both attackers against all 99 enemies. Judge clearance at approach, strike, release and landing. The intended palm, wrist and blade contacts have separate tolerances.
- `PACK_FIT_SAMPLES=20 node tests/unit/run.mjs pack-fit` checks pack bodies in several poses. Inspect thin straps in the render too. In particular the left shoulder web of the M11 Sniper can turn through the collar.
- `SHOULDER_HZ=120 PRONE_FIT_HZ=120 node tests/unit/run.mjs cheek-weld` samples aim, recoil and changes of position more densely. Inspect the right hand as it reaches from a slung rifle to the forward grip. There is still a visible separation for a few frames.
- `node tests/unit/run.mjs issued-` and `node tests/unit/run.mjs stock-rest` test shared stocks, bipod links, gun-to-hand distance, sling and kit. Check the support plane against the lowest transformed weapon vertex across both weapon detail bands.
- `node tests/unit/run.mjs dress-collar` checks the shirt against the service coat. Cast 84 more rays per face through the small patch beneath the Colonel's and disguised Spy's chins. The original atlas splits there. Joining the triangles without their own UVs stretched the intervening jacket and black margin across the throat.

The [field sling](sources/field-sling.json) informs the leather and drape. Follow the game's own two swivels for the attachment. The [conductor](sources/conductor-coat.json) and [officer](sources/khaki-coat.json) guide the lapels. Compare the [unladen pose](sources/unladen.json), [lifted chin](sources/raised-chin.json) and [tucked chin](sources/tucked-chin.json) against the fitted stance. These are visual studies. Keep them out of the game download.

## Reference basis

Existing Higgsfield studies [lineup](sources/stature.json), [engineers](sources/engineers.json), [column](sources/column.json), [civilian cap](sources/civilian-cap.json), [field helmet](sources/field-helmet.json), [service kit](sources/service-kit.json) and [M40](sources/shell.json) guided the overall proportions and garment clearances. The M40 study is a silhouette reference for the related steel shell. The [panto frames](sources/panto.json) and [silver moustache](sources/silver-whiskers.json) are earlier costume studies billed at 0.75 credit each in December. Their receipts record the historical charge. Reusing all nine studies for this character pass spent zero credits. Each original PNG sits beside its receipt, outside the playable build.

The [Deutsches Historisches Museum M35](https://www.dhm.de/lemo/bestand/objekt/mi013949-02) gives a 240 × 290 mm width and depth reference. The [museum's tropical helmet](https://www.dhm.de/lemo/bestand/objekt/tropenhelm-afrikakorps-1941) guides materials. A [size 56 tropical specimen](https://www.emedals.com/collections/europe-germany-third-reich-headgear-army-helmets/products/germany-heer-a-tropical-pith-helmet-second-pattern-by-apn-g59347) guides the broader brim. Actual sizes varied. The [Australian Army anthropometric survey](https://www.dst.defence.gov.au/sites/default/files/publications/documents/DSTO-TR-3006.pdf) offers modern comparison points for head and shoulder breadth. The game measurements use different landmarks and serve as a screening tool.
