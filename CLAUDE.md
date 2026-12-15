# SHADOW SIX: rules for every commit and push

## CI and testing gates
- CI on GitHub (`.github/workflows/ci.yml` and `pages.yml`) must always be green.
- Run `tools/ci/check.sh` before every commit and push: it runs the same steps locally (`npm ci`, `npm run build`, the Pages site checks, all four unit-test shards) on the committed tree, on the workflows' Node 24 version, in about 5 minutes.
- Never commit or push with a failing check. Fix the cause first — a failing test is a real problem until proven otherwise; do not loosen or weaken a test to hide a regression (e.g., `tests/unit/veg-water.test.mjs`, `tests/unit/line-extras.test.mjs`).
- Add targeted unit tests alongside non-trivial fixes (e.g., `tests/unit/art-m01.test.mjs` in `3bf77e82`, `tests/unit/art-m02.test.mjs` in `931338b3`, `tests/unit/snow-winding.test.mjs` in `fda5580d`, `tests/unit/power-lines.test.mjs`).

## Progress log (`docs/PROGRESS.md`) and commit structure
- Every mission or feature commit must append a summary entry to the bottom of `docs/PROGRESS.md` in the same style as the M01/M02 placement-review and merge entries (`3bf77e82`, `931338b3`, `3314e262`, `fda5580d`, `8742d047`), in addition to any detailed audit log (such as `docs/placement-audit/AUDIT-LOG.md`):
  - Heading: `## YYYY-MM-DD: <Topic / Mission> (<branch-or-scope>)`
  - Motivation/scope line, concrete bullet list of findings and fixes (item IDs, old → new coordinates/rotations, visual-only vs gameplay/grid impact, collision findings/fixes).
  - `- **Verify.**` / `- **Gates:**` section recording: visual check, solution verification (as-is or recomputed, WIN time, objectives, detections/exposures `0/0`, jitter runs when run), collision probes, `navcache --check all` / refreshed caches, and `tools/ci/check.sh` pass count (or explicit note if a sandbox lacks Node 24).
  - `- Evidence:` naming the local screenshot folder/pairs.
- Keep one focused commit per mission or scoped change. Commit messages must state what changed, solution status (as-is or recomputed + WIN time + `0/0`), collision check result, navcache status, and `tools/ci/check.sh` / unit-test result.
- Do **not** commit or push audit screenshots to git; store before/after pairs locally outside the repo (`~/placement-audit-screenshots/<mission>/`) and name them in the audit log / `PROGRESS.md` evidence line.

## Map, snow, and navcache invariants (from `3bf77e82`, `931338b3`, `fda5580d`, `ec60dedd`)
- **Nav caches (`tools/solutions/navcache/*.{json,print.json}`)**: format-2 print records hash every `NavGrid` layer, the mission's authored data (`missionPrint`), and every browser input file. Whenever a navcached mission (`m03, m04, m07, m13, m18, m20, m21, e01..e08`) or shared map-build source changes, refresh its cache with `node tools/solutions/navcache.mjs <id>` (or `all`) on Node 24 so `tests/unit/navcache-print.test.mjs` stays green.
- **Snow rut model (`src/world/line-extras.js`)**: moving street furniture near snow ruts can alter `roadObstacles`-driven rut swerves (`src/world/roads.js`). Check `tests/unit/line-extras.test.mjs`, and add `LINE_EXTRAS.<id>.keepOuts` when moving an obstacle that existing ruts swerved around (see M01 `3bf77e82` and M02 `931338b3`).
- **Snow GLB winding guard (`src/art/snow-winding.js`)**: snow maps draw guarded library GLBs byte-for-byte as master (`tests/unit/snow-winding.test.mjs`, `fda5580d`). Prefer load-time geometry/material fixups in `src/art/building-fixups.js` over mutating guarded GLB binaries.
- **Collision integrity**: every mission change must keep solid collision airtight (walls, buildings, vehicles, fences, closed doors/gates, stairs/ramps/railings) and verify both blocked crossings and legitimate routes.
