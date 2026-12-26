# Front end artwork

These are the six accepted Higgsfield masters for the title and the campaign menu. The four theatre views use the project's own engine captures as layout references. The field uses our previous Blender landscape. Retrieve the reference plates from `bcc78a38` under `assets/ui/diorama/` and `assets/ui/keyart/sky-1600.webp`. The fictional commando was generated separately on blue for independent sizing. The keyboard prompts, type, fire, planes, compass and infantry are drawn by the game.

| Master | Subject | Credits | Served bytes |
| --- | --- | ---: | ---: |
| commando | Green Beret and sling | 0 | 35,512–234,835 AVIF |
| panzer | Field and burnt Panzer | 0 | 33,035–86,716 AVIF |
| snow | Norwegian port | 0 | 243,662 WebP |
| temperate | River crossing | 0 | 242,330 WebP |
| desert | Fort and derricks | 0.75 | 243,602 WebP |
| coast | Shipyard | 0.75 | 233,848 WebP |

The adjoining JSON files give the exact prompts, model, UTC date, charge and SHA-256 digests of both the original and the retained master. `rejected.json` records the two discarded generations. The first port omitted the half-track. The first crossing omitted the sandbag position. Both revisions used the original reference again and cost zero credits. Eight generations consumed 1.50 credits in all, leaving 976.33. The local review set keeps the full PNGs and comparisons under `/workspace/graphics-proof/38-front/`. Source plates stay out of the web build.

## Rebuild

Use Python 3 with NumPy and Pillow 11.3.0 with AVIF support. From the root run `python3 tools/ui/keyart/front.py`. An optional list of names limits the work to `title`, `coast`, `desert`, `snow` or `temperate`. The originals were packed to WebP with method 6 and quality 93, raised to 96 for the blue screen. The script verifies these six inputs before resampling, checks the encoded variants and prints the alpha outline used by `src/ui/hero-art.js`. The legacy Blender figure generator can overwrite the title variants. Rebuild the current title after any reference render.

Recheck the face rectangle and alpha outline for a new hero. Check tank registration with `splash-form-factor` and the placement of actors against the banks and roads with `menu-ground`. The four 65-sample flight horizons in `src/ui/menu-model.js` use the nearer terrain, trees and masts. Snowy peaks are behind the aircraft. The automatic ridge detector also picked up clouds and was unsuitable without correction. Compare full motion in `menu-dogfight` and `menu-bombers` when replacing any still. Small structures and rigging can differ from the original terrain masks at the scale of an individual soldier.
