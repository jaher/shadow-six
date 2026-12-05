<!-- @renumber-skip (this page holds the old ids on purpose) -->
# BEL mission ids: the renumbering of 2026-12-04

Paris Burning, our own mission, is played 15th in the *Behind Enemy Lines* campaign (22 August 1944, between
*D-Day Kick Off* and *The End of the Butcher*). On 2026-12-04 the mission ids were renumbered to follow the campaign
order, so that every BEL id is its campaign number again ("Mission N" is `mNN`):

| Old id | New id | Mission | Campaign number |
|---|---|---|---|
| `m21` | `m15` | Paris Burning | 15 |
| `m15` | `m16` | The End of the Butcher | 16 |
| `m16` | `m17` | Stop Wildfire | 17 |
| `m17` | `m18` | Before Dawn | 18 |
| `m18` | `m19` | The Force of Circumstance | 19 |
| `m19` | `m20` | Frustrate Retaliation | 20 |
| `m20` | `m21` | Operation Valhalla | 21 |

`m00`–`m14`, `b00` and the LIGHTS OUT missions `e01`–`e08` kept their ids. Titles did not change.

## What was renamed

`tools/dev/renumber-bel-missions.mjs` renamed every file named by one of the seven ids (mission files and scripts,
per-mission art modules, solutions, walkthroughs, film cuts, nav caches, tests, narration folders, loading stills,
reference frames, docs and screenshots, Blender build lists, allow-lists) and rewrote the ids and the names built on
them in the code, the tests, the tools and the docs (`'m21'`, `m15:`, `m20MinRank`, `_m21Charges`, `buildM17Art`,
"M15's canal", `scripts/m17-art.js` …). It maps in one pass (no `m15 → m16 → m17` cascade) and leaves alone: asset
bytes (only their paths and the narration index changed), dated history (`docs/PROGRESS.md`, `docs/RESUME.md`), git
branch names (`sol/m20-v2`, `art2/m16` …), other checkouts' paths, research source names, SVG path data and base64
runs. The renumbering is master's commits "Renumber BEL mission ids (1/2)" (every file to a temporary name) and
"(2/2)" (the new names and the content; trailer `Renumber-Bel-Missions: 2/2`), then the hand-made changes below.

## What keeps the old ids, on purpose

- **Seeds.** Every hash that took a mission id (the soldiers' looks, coats and jitter, library building picks,
  flyovers, the castle art's seeds) takes `seedKey(id)` from `src/core/mission-ids.js`, the id the mission had, so
  every mission draws and plays byte for byte as before.
- **Passwords (§8.3).** A code carries a password *slot*: the number of the id the mission had when its codes were
  first issued (`passwordSlot`: Paris Burning 21, The End of the Butcher 15 … Operation Valhalla 20). Every code ever
  issued opens the same mission, and the same mission is issued the same code. (Codes issued between the import of
  Paris Burning and the campaign-slot fix, 2026-12-03/04, when Paris sat in the list with number 21 and the five
  missions after it were numbered one higher, already opened the next mission from that fix on; one code cannot mean
  two missions.)
- **Records.** Careers (`shadowsix.career.v1.BEL`, record v1/v2 → v3), quick / slot / auto saves and exported saves
  (snapshot v1 → v2) and the profiles' last operation are mapped from the old ids once, when read; they are written
  back on the new ids. The walkthrough's remembered timeline is read from its old key once. The debug level select's
  cached captures (IndexedDB `dbg:<id>`) cannot say which ids they were filed under, so they are not moved: a capture
  carries the ids version and the build it was made by (`src/debug/debug-thumbs.js`), one without them is never
  shown, is deleted and is retaken; until then the tile shows the shipped `assets/ui/debug-thumbs/<id>.jpg`. The other
  browser-stored records hold no renamed id to map: the debug, audio and UI options name no mission; the tips seen
  name only m00–m03 tips; the save slots' metadata and thumbnails are keyed by slot (the slot's mission and number come
  from its save, migrated).

## Moving a branch that forked before the renumbering

A plain `git merge master` cannot do it: the old and the new names are mostly the same seven sets of files, so git
would pair `tools/solutions/m16.solution.mjs` (now The End of the Butcher) with the old `m16.solution.mjs` (Stop
Wildfire) as one modified file. Take the renumbering as a merge instead, with master's copy of the script:

```sh
cd <your worktree>                     # on your branch, everything committed
git show master:tools/dev/renumber-bel-missions.mjs > /tmp/renumber-bel-missions.mjs
node /tmp/renumber-bel-missions.mjs --adopt   # (--ref=<branch> if the renumbering is not on master yet)
git merge master
```

`--adopt` merges master as it was just before the renumbering first if your branch is older (stop and resolve if that
merge conflicts, then run `--adopt` again), then records a merge of the renumbering commit whose tree is your branch
renumbered by the script, including your own new files and lines on the old ids, and renames your local untracked
nav caches (`tools/solutions/navcache/m21.json` → `m15.json`). After it, `git merge master` merges file by file under
the new names. Check what your branch added with `git grep -nE "\bm(1[5-9]|2[01])\b"` before you push: new names you
made up that the script cannot know (a new id-keyed table, a new `Geo('m21:…')` seed: use `seedKey`) need a look.

A patch or commit made on the old ids (for example a commit on the public repo):

```sh
git format-patch -1 <sha> --stdout > old.patch
node /tmp/renumber-bel-missions.mjs --patch=old.patch --out=new.patch
git am new.patch          # the context lines are on the new ids now; if it does not apply, git am --abort
```
