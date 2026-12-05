# Debug level select thumbnails

One 480×270 JPEG (≤ 25 KB) per level the `?debug` level select lists, `<id>.jpg`, and `thumbs.json`, which lists
every id with its file's content hash (the tiles' URLs carry it). A tile shows the browser's own capture of a debug
play on the running build when there is one, else this picture (`src/debug/debug-thumbs.js`); they are fetched only
when the select opens. Not shipped: this README.

They are taken from the real game, at the live capture's moment (2.5 s into a debug play, default options), by:

```sh
CHROME=<chromium or wrapper> node tools/ui/debug-thumbs.mjs          # every level (about 1 min each, one at a time)
node tools/ui/debug-thumbs.mjs m15 e03                               # just these; thumbs.json keeps the others
```

Retake them when a map's art changes or a level is added, and commit the jpgs with `thumbs.json`:
`tests/unit/debug-thumbs.test.mjs` fails for a listed level without one, or a hash that is not its file's.
