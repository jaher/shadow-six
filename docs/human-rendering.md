# Human characters in Shadow Six

Use the [renderer checklist](renderer-checklist.md) with [individual reviews](materials/people.tsv), [headgear measurements](materials/headgear.tsv) and [body proportions](materials/proportions.tsv). The manifest has 130 models. The human review covers nine commando outfits, 99 enemies and 12 guests. The seven other animals and three dogs have different anatomy.

The [rig measurements](materials/cast-rigs.tsv) come from the distributed GLBs. Run `node tools/art/cast-rigs.mjs --check` to compare every human with the table. Source body levels, maps and poses have separate costs. All 120 humans supply three body LODs and ten connected digit chains. None supplies facial morph channels or joints named for an eye, lid, lip or jaw. The runtime supplies its own deformation. `facial-relief.js` and `eyelid-fit.js` move the eyelids and jaw. `face.js` offsets the pupil in the close shader. None of those measurements by itself verifies speech timing. Left and right measurements give the sum of the three links after joint 01 in millimetres, in thumb, index, middle, ring and little finger order. The thumb chain starts deep in the palm, so its sum includes the metacarpal. These are lengths in the bind skeleton, independent of how much skin the camera sees.

**A code path, a numeric check and an accepted shot are separate results.** A clean static mesh can still fold between poses. A single camera can hide an open grip or an iris sliding under the lid. Keep failed comparisons. Record the rig, costume, mission, lighting, action, camera, quality, time, proof paths and remaining defect in the [asset ledger](asset-ledger.md).

## Review order

| Surface or movement | What exists | What still needs a visible check |
| --- | --- | --- |
| Trigger and support hands | `field-grip.js`, `stock-seat.js` and `knuckles.js` drive weapon-local grip, crease and nail placement. The eye rig uses baked hands. | Compare individual digits to the bind shape. Test the web, pad compression, nail bed, wrist and contact during pickup, crawl, fire, reload, stand-up, stab and recovery. Check pose-space corrections at full and restricted detail. |
| All service weapons | The enemy loadout covers 60 Kar98k, 12 P38, eight MP40, six MG34, six Luger and seven unarmed rigs. Each weapon has different sockets. | Measure hand and finger IK clearance on each stock or handle and visible support in profile. A rifle socket alone proves nothing about finger contact. |
| Skull, neck and shoulders | `head-form.js`, `head-fit.js`, `neckband.js`, `dress-collar.js` and headgear fits. | Check anatomical height without hats, jaw to throat, exposed ears, collars and straps while turning. Keep the accepted tram cap fit. Inspect the Sniper’s dark cheek edge in M11 and the Colonel’s tunic. |
| Skin | `portrait-grain.js` and `field-finish.js` vary close detail and surface response. | Preserve high-frequency pore normals in the oily PBR reflection. Soften the diffuse term with subsurface scattering and thickness at ears, nose and fingers. Compare cheek, palm and forearm in grazing, back and side light. Check sweat, dirt, cold, wetness, rim and fill, contact shadows, crease AO, curvature and cavity maps. Full diffusion remains open. |
| Eyes | `face.js` includes iris colour, horizontal gaze, upper shadow and fixed glints. | Check a refracting cornea, iris depth and parallax, wet tear line, eyelid margins, lashes and brow shadows. Keep both eyes fixed on one target. Test controlled saccades and blink timing. A glint alone does not demonstrate refraction. |
| Expression | The fitted rest sculpt, lid, cheek and mouth features depend on the head and outfit. | Check FACS action units, paired expression blendshapes, compression-driven wrinkle maps, lip seal, cheek volume, mouth cavity, teeth and tongue. Check whether the jaw uniform follows each voiced line and verify lip sync on screen. Avoid adding speech during idle. |
| Hair | `scalp.js` supplies cut, tint, recession and greying. Accessories use fitted shells. | Audit individual temple hairs, broken edges, brows, stubble and beards against light and dark backgrounds. Compare strand direction on cards or fibres with Kajiya–Kay and Marschner highlights. Prioritise the bare Sniper, farmhand and sideburns under peaked caps. |
| Cloth and equipment | `tailoring.js`, `armholes.js`, `coat-tail.js`, `fibre-map.js` and `field-finish.js` shape seams and cuffs and layer wear on boots and hardware. | Compare fabric PBR weave, fuzz, sheen and cloth simulation or joint corrections against the bent sleeve. Distinguish worn leather, metal and canvas. Inspect the pack yoke front and back for air gaps and piercing. |
| Locomotion | Skeletal clips, pose corrections, knee seating, boot and pack fits. | Check IK/FK handover, foot IK, planted soles over slopes and steps, pose-space muscle volume and skin sliding. Check breathing, eye and head micro-motion, secondary motion of sling, hem and pack. Verify the same pose in the mirror and through glass. |
| Contact and fall | `round-surface.js` finds the visible surface at impact. The fall follows the shot. | Check ragdoll and directional hit reactions, limb and gear separation, weapon release, ground contact and wound decals against the moving skin. Preserve censorship and existing damage and detection ticks. |

All runtime paths above are under `src/art/` or its character subdirectories. Treat changes to the source rig, portrait, pressure fallback, eye mesh and tactical mesh as distinct until each has passed.

## How to compare

1. Pick the weakest visible rig for a reference. Reuse matching studies from [materials](materials/README.md) before requesting new work. Record model, prompt, provenance, balance and spend.
2. Take matched front, side, three-quarter and back views. Hold camera, lighting, animation time and the weather seed fixed. Include wireframe and shaded close-ups. Also compare the same actor from the shoulder and across the map.
3. Sample fast transitions between the authored keys. Measure triangle area, ratio of principal stretches, reversed normals, bent corners, joint lengths, contacts, skin and gear intersections. Include both hands and both sides of every asymmetric detail.
4. Vary mission and quality. Count calls, triangles, texture storage and frame time. Compare Low under memory pressure against High. Keep facial detail near the camera, and track fingers and profile through zoom reversals.
5. Confirm the playable shot, damage, movement, path and detection still match. Include failed iterations in the local gallery. Never put screenshot or video captures in Git.

## References for trials

- Separate specular detail from skin diffusion using [GPU Gems 3 on real-time skin](https://developer.nvidia.com/gpugems/gpugems3/part-iii-rendering/chapter-14-advanced-techniques-realistic-real-time-skin). For expression-dependent detail see [USC on skin microstructure](https://vgl.ict.usc.edu/Research/SkinStretch/).
- Compare eye depth and material boundaries against [Epic’s character rendering notes](https://dev.epicgames.com/documentation/en-us/unreal-engine/photorealistic-character?application_version=4.27). Use [Marschner et al.](https://www.graphics.stanford.edu/papers/hair/) for directional fibre highlights and [Disney’s sheen study](https://disneyanimation.com/publications/practical-volumetric-sheen/) for fabric.
- For joint corrections, see [Lewis, Cordner and Fong on pose-space deformation](https://www.scribblethink.org/Work/PSD/PSD.pdf). For expression channels, compare [ARKit’s blend shape locations](https://developer.apple.com/documentation/arkit/arfaceanchor/blendshapelocation). These are references for testing. They add no runtime dependency.

## Hands in motion · pass 55

Run these from the repository root on Node 24. Keep the measurements with the local gallery.

```sh
node tools/art/cast-rigs.mjs --check
node tools/art/cast-nails.mjs > /tmp/cast-nails.tsv
node tools/art/bake-sight-hands.mjs --check
node tools/art/bake-field-grip.mjs --check
node tests/unit/run.mjs transfer-grip
node tests/unit/run.mjs rifle-mount
```

- The [rig register](materials/cast-rigs.tsv) covers the 120 humans. The nail survey samples both LOD0 hands in the bind pose. It follows the dominant finger weights and estimates surface area in mm². The old masks span 24.41–182.83 mm². The revised ones span 67.53–137.28 mm², with no sampled spill onto another digit. This is a check on placement. Base colour, gloss, free edge, cuticle, nail curvature and lighting still need separate views. Keep the area formula aligned with `knuckles.js` when changing a plate.
- The Sniper uses distinct fitted hands in the sight and on the carried rifle. Rebuild both from `sight-fit.mjs`. Check principal stretches, foldovers, normal continuity and clearance against the moving bolt and timber. Review the pressure path separately. At low screen coverage let the fine ridges disappear first.
- Recheck the free hand against long coats and trouser legs through `go_prone` and `get_up`. The stock clearance checks do not cover these contacts. Also check the sleeve at the shoulder and the opposite hand on weapons other than the No. 4. The [two reference studies](materials/README.md#pass-55--grip-study) help judge fit and finish. Neither certifies the anatomy.

## Free hands · pass 57

Check a soldier at rest, then follow the empty hand past the knee while dropping and rising. The [Higgsfield hand study](materials/README.md#pass-57--resting-hand) gives a useful reference for the bend of each finger. On the bag carrier, compare both hands. Her left hand must stay on the bag as she breathes.

```sh
node tests/unit/run.mjs rest-fingers
SLEEVE_ARC_STEPS=96 node tests/unit/run.mjs free-hand
KNIFE_SWEEP=all node tests/unit/run.mjs knife-clearance
```

- Sample 97 instants in each direction on every human rig. Compare the skinned LOD0 triangles assigned to the left forearm and fingers with the lower body. This catches a hand crossing the thigh even from an angle that hides the fingers.
- In the second test, take 15 samples of the shared idle, look-around and two Grethe clips. Compare the skin of both hands against clothing and kit on the body mesh. Omit the stitched cuff seam and the engineer’s hand-mounted tool. The other 37 rigs use different idle clips. Test folded arms and deliberate grips separately.
- These checks sample the animation before the shader deforms the grip. For the Sniper, also inspect the live motion from a fixed camera while the stock passes the cheek. Check both the shooter’s wrist and the support sleeve. Inspect cloth and shadows at more than one distance.
- The grab blends each actor into a fitted contact pose. It used to sample the everyday idle for the fingers and shoulders. The initial relaxed idle let the guard’s index fingertip cross his own stock 16 ticks before the Marine’s strike. Widening the stock path still left elbow contacts on other uniforms. Preserve the original rotations on the affected tracks for the grab. Check the crawl approach between ticks and test the long approach against every guard, from the front and behind.
