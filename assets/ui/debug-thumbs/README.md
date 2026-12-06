# Debug level select thumbnails

One 480×270 JPEG (≤ 25 KB) per level the `?debug` level select lists, `<id>.jpg`, and `thumbs.json`, which lists
every id with its file's content hash (the tiles' URLs carry it). Each is a showcase shot of the level's landmark or
objective (the castle, the battleship, the casemates, the V-2 pads…) taken in the real game: the game camera (pitch
40°) on the view stored for the level in `tools/ui/debug-thumbs-views.json`, the mission's own lighting, no UI. A tile
shows this picture; only a level without one (a dev map, a level added since) shows the browser's own capture of a
debug play on the running build (`src/debug/debug-thumbs.js`). They are fetched only when the select opens. Not
shipped: this README.

The tile cover-crops the picture to a 72 px high band (146 px wide on a 1920×1080 desktop: the middle 88 % of the
height shows; 171 px on a 390 px phone: the middle 75 %), so each view keeps its subject in the middle of the frame.

```sh
CHROME=<chromium or wrapper> node tools/ui/debug-thumbs.mjs          # every level (about 2 min each, one at a time)
node tools/ui/debug-thumbs.mjs m16 e03                               # just these; thumbs.json keeps the others
node tools/ui/debug-thumbs.mjs --probe=m16 --try='{"yaw":30}'        # framing trials (previews of both tiles), no assets
```

A view marked `"keep": true` is never retaken: M15 Paris Burning keeps the picture the user chose (2026-12-05). Retake
the others when a map's art changes or a level is added, and commit the jpgs with `thumbs.json`:
`tests/unit/debug-thumbs.test.mjs` fails for a listed level without a picture or a view, or a hash that is not its
file's.
