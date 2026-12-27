# Walkthrough files (debug VIDEO MODE)

Debug mode's **WATCH WALKTHROUGH** plays a mission's scripted solution live in the game, as a guided film: a camera
director frames each moment, a caption panel narrates who does what and why, and a chapter card opens each stage. It
uses two authored files and a generated order schedule under `tools/solutions/`.

| File | Who writes it | What it holds |
|---|---|---|
| `mNN.solution.mjs` | the solution | `STAGES` + `solve(D, ctx)` (driver API: `tools/solutions/driver.mjs`). Stage ids and `D.checkpoint('<id> …')` calls are the anchors the walkthrough hangs on. |
| `mNN.walkthrough.mjs` | the solution's author too | chapter titles, one narration step per checkpoint, optional camera and cone cues. Text only: no game code, no imports needed. |
| `orders/mNN.mjs` | `record-orders.mjs` | Orders, wait cues, chapters and checkpoints indexed by simulation tick. |

**Nothing else to register.** Video mode lists every mission that has a `mNN.solution.mjs`; the walkthrough file is
picked up next to it (the dev server lists the folder, the web build bundles every `*.solution.mjs` /
`*.walkthrough.mjs` it finds). A solution without a walkthrough file still plays, with the stage titles and the
checkpoint names as captions. A mission without a solution shows "No walkthrough yet".

### Keeping both playback modes moving

After changing a solution or the map it plays on, run `node tools/solutions/record-orders.mjs m03` with the
affected mission IDs. Run it again with `--check` to compare the files against a fresh browser solve. Use
`all` to verify the complete set. The recorder requires a win with zero detections and zero exposures.
Review the new orders and play the mission before committing them.

Both modes load only the selected mission’s inputs. At a matching start they issue each click to the live
unit on the original simulation tick. The game still runs every movement, patrol, action, fuse and sight check.
If the schedule is missing or the initial layout, rules or spawns differ, the solver plans live.
Live searches can still take time on custom starts.

The opening title waits for Start. Chapter captions then stay on screen while the action continues.
During a long wait for a patrol, the timer shows mission time until the next order. Manual speed and
pause remain under player control. AUTO can use spare frame time to advance quiet stretches faster,
then slows for an action, a trap or an explosion.

Check a file with `node tests/unit/run.mjs walkthrough` (it validates every `*.walkthrough.mjs` against its solution
and its mission). Format version: **1** (stable; new fields will only ever be optional).

## How the walkthrough maps onto a solution

- **Chapter** = a solution stage (`STAGES[i][0]`, e.g. `'A'`). Its card shows when the stage starts.
- **Step** = the stretch of play that ends at a checkpoint. Step `A2` is shown from the moment checkpoint `A1` is
  reached (or from its chapter's start, whichever is later) until `D.checkpoint('A2 …')` runs. So **write each step
  as what is about to happen**, leading up to its checkpoint: "The sergeant walks back and steps into the bear
  trap" for the checkpoint `A2 sergeant e1 trapped`.
- Put a checkpoint after every action worth narrating (a kill, a distraction, a vehicle boarded, a charge set, an
  objective). Checkpoint ids are a stage letter + a number (`A1`, `A2`, … `J2`; a suffix is fine: `G5b`), unique, in
  play order.
- A checkpoint the solution sets only on one branch (`if (...) D.checkpoint('G5b …')`) still gets its step. In a run
  that skips it the caption moves on at the next checkpoint, and a jump to it stops at the next one.
- Long waits (a patrol walking off, a cone sweeping past) need no step of their own: AUTO speed (the default) runs
  them fast and slows down by itself for the moments that matter, and the caption stays on the step being waited for.
  AUTO reads the step too: its `who` closing in on a guard named in its `look` slows the play down ahead of the
  action, and a new caption is never played faster than 2.5× while it is read. A true wait (nobody acts, the solution
  waits in a `D.until`, a sneak's gap or a timer of 2 s or more) is skipped as a time-lapse — drawn every frame, as fast
  as the frame budget allows, the AUTO eases still on (a guard walking onto a set trap brings it down to 1× at the
  snap) — under a tag reading "⏩ waiting: <the until's label>": so write those labels for a viewer ("e19 down his
  beat, p5 by the decoy"). A boat rowed or a vehicle driven is never a wait, even turning on the spot between legs.

## The file

```js
// tools/solutions/m03.walkthrough.mjs
export const WALKTHROUGH = {
  version: 1,
  mission: 'm03',
  title: 'Reverse Engineering',             // shown on the opening card (default: the mission's own title)
  intro: 'Destroy the bunker, blow the dam and escape in the truck, without ever being seen.',
  chapters: [                                // one per STAGES entry, same ids, same order
    { id: 'A', title: 'The plateau', say: 'A patrol of three walks the plateau path. All three must go, silently.' },
    // …
  ],
  steps: [                                   // one per checkpoint, in play order
    {
      cp: 'A1',                              // the checkpoint this step leads up to
      who: 'sapper',                         // acting commando(s): role or [roles]
      say: 'While the patrol walks off east, the Sapper crawls onto its path and sets a bear trap; the Green Beret lays his decoy beside it, switched off.',
      look: [[97, 13], 'e1'],                // also frame these (optional)
      cones: ['e1', 'e2', 'e3'],             // draw these guards' vision cones during the step (optional)
    },
    {
      cp: 'A3', who: 'greenberet',
      say: 'When the two troopers calm down and walk back past the decoy, the Green Beret switches it on by radio. Both stop and stare at it.',
      cones: ['e2', 'e3'],
      beats: [                               // finer cues inside the step, fired by live events (optional)
        { on: 'greenberet:decoyToggle', look: ['decoy', 'e2', 'e3'], shot: true },
      ],
    },
    // …
  ],
  outro: 'Mission complete: three objectives, four commandos home, never spotted.',
};
```

### Fields

**Top level**

| Field | Required | Meaning |
|---|---|---|
| `version` | yes | `1` |
| `mission` | yes | mission id (`'m03'`), same as the file name |
| `title` | no | opening card title (default: the mission's title) |
| `intro` | no | opening card text: the goal and the approach in one or two sentences |
| `chapters` | yes | one entry per solution stage, same ids, same order |
| `steps` | yes | one entry per `D.checkpoint` of the solution, same ids, same order |
| `outro` | no | text on the closing card after the win |
| `pitchAt(x, z)` | no | function → camera pitch in degrees for a view centred on (x, z); for maps where the game's 40° view hides men behind a cliff (M3 re-exports the film's `pitchAt` from `m03.cut.mjs`) |

**Chapter** `{ id, title, say? }`: `id` = the stage id; `title` = 2–6 words ("The plateau", "The bunker (objective
1)"); `say` = one sentence: the situation and the goal of this stage.

**Step** `{ cp, who?, say, look?, shot?, cones?, zoom?, beats? }`

| Field | Meaning |
|---|---|
| `cp` | the checkpoint id this step ends at (the first word of the `D.checkpoint()` name) |
| `who` | the acting commando: `'greenberet'`, `'sapper'`, `'diver'` (Marine), `'spy'`, `'driver'`, `'sniper'`, or a list. Shown as the caption's label; the camera follows him (aboard a vehicle: the vehicle). Omit when nobody acts (a guard walking into a trap): the camera then follows the commando the last order went to. |
| `say` | the narration: **who does what, and why**, 1–2 sentences, at most 240 characters. Name guards by their tag (e18) or their job ("the bunker gunner e34"). Present tense. No coordinates. |
| `look` | things to frame together with the actor: a guard's tag (`'e18'`), a commando role, any id from the mission file (structure, vehicle, interactable, marker, switch: `'dam_bunker'`, `'raft'`, `'fence_switch'`), `'decoy'` (the Green Beret's decoy), `'charge'` (the last armed charge), or a point `[x, z]` |
| `shot` | `true`: frame only `look`, not the actor (a guard's reaction, a building about to blow) |
| `cones` | guard tags whose vision cones are drawn during the step. Default: the guards in `look` plus every guard whose cone reaches within 6 m of the actor. `[]` = none. |
| `zoom` | `'close'` or `'wide'`: a hint for the framing (default: fit actor + look) |
| `beats` | a list of cues inside the step, each fired once, in order, by a live event (below) |

**Beat** `{ on, say?, look?, shot?, cones?, hold? }`: when `on` happens during the step, `say` (if any) replaces the
step's caption for the rest of the step, and `look` / `shot` / `cones` replace the step's camera cues for `hold`
seconds of game time (default: until the next beat or the end of the step).

`on` is one of:

| `on` | fires when |
|---|---|
| `'<role>:<ability>'` | that commando is given that ability order: `knife`, `harpoon`, `decoyDrop`, `decoyToggle`, `distract`, `trap`, `cutters`, `timeBomb`, `use`, `hand`, `drop`, `shovel`, `enterVehicle`, `leaveVehicle`, … (the ability ids of `src/abilities`) |
| `'<role>:<ability>>e18'` | the same, aimed at that target (`'diver:harpoon>e2'`) |
| `'<role>:move'`, `'<role>:run'`, `'<role>:crawl'` | that commando is sent somewhere (walking / running / crawling) |
| `'kill:<tag>'` | that guard dies |
| `'objective:<id>'` | that objective is done (`'objective:o1'`) |
| `'state:<tag>:<STATE>'` | that guard's brain enters `STATE` (`DISTRACTED`, `DECOY`, `ALERT`, …) |
| `'alarm'`, `'alarm:off'` | the alarm starts / dies down |

### What the director does on its own

You do not need cues for these; they happen in every mission:

- follows the acting commando (`who`, else the last ordered one), his vehicle while he rides;
- an ability aimed at someone or something (knife, harpoon, distract, use, enter a vehicle) frames the man and his
  target until the action ends; any key action (those, a charge, the uniform, the raft…) is held until it has
  visibly finished — the unit's own action, the rest of its clip, its victim's fall — plus a 1 s beat, before the
  camera, the caption or the next chapter's card moves on (src/debug/action-hold.js);
- every order selects the man it goes to (portrait, knapsack, stance hand, selection ring);
- every sniper shot is shown through the Sniper's scope (src/debug/walkthrough-scope.js): from the rifle order the real
  lens comes up off the man (the target is the order's), searches round him, settles on him, the shot's recoil and
  the hit in the glass, then down — a second shot right after swings to the next man in the same sequence; the
  director frames the man (with the Sniper and the step's `look` near him) and the clock is slowed for it (the shot's
  tick is the scripted one);
- an armed time bomb is framed for the last seconds of its fuse and the blast; a finished objective is held on
  screen for a moment;
- a guard's cone is drawn while he is in `cones`, in `look`, or close to the actor;
- a calm camera (user 2026-11-09: "Debug solutions dont need the camera to be moving around so much, it used to be
  more static before"): a framing is held while the acting men stay in its dead zone (the middle 70% of the free part
  of the screen) — a man walking out of it is followed by sliding the picture just enough, never re-centred step by
  step; a new subject moves the camera at once only for what matters (an action watched, a charge or a blast, a
  `shot`) or when he is off screen, otherwise once the framing has been held 3.5 s; a man at work keeps the shot 4 s
  while another takes his turn (no ping-pong); slow critically damped pans and zooms, the zoom changed only for a
  real difference, one eased move (or a cut, in a time-lapse or past 70 m) for a long way; a skipped wait holds on the
  waiting men with what they wait for when it is near;
- `pitchAt` where the file gives one, and the player's own yaw, swung aside (30° or 55°) only once a building has hidden
  the men for 2 s (the guards in the shot: 4 s), kept for the rest of the shot (trees, smoke, glass and other
  see-through meshes never count);
- the acting men always stay in the picture: when not everything fits even zoomed out, the farthest `look` targets
  are left out first.

### Style

- Say **why**, not only what: "The Spy chats up e18 from his west side, so e18 turns his back on the gate the Green
  Beret will crawl through." Not "Spy: distract e18".
- One step = one idea. Two or three short sentences at most; the viewer reads it at 1×.
- Use the commandos' names as the game shows them: the Green Beret, the Sapper, the Marine, the Spy, the Driver, the
  Sniper. Guards by tag (e18) or job (the bunker gunner).
- No numbers the viewer cannot see (coordinates, timings in ticks). Distances in metres are fine when they matter
  ("13 m from the bunker, inside the gunner's hearing").

### Straight, decisive movement (solutions)

A sneak on foot (`D.sneak` / `sneak.mjs sneak`, mode `crawl` / `walk`) plans on 1 m cells in eight directions, timed
below a man's own pace. Clicked a few cells at a time, that walked as a zigzag of short legs with a halt before every
click (user 2026-10-15, watching M3: "Looking at mission 3 the trajectory of commandos is very zig baggy, making it more
straight and decisive. Longer trajectories rather than zig zagging in small trajectories"). A solution that sets
`D.straightDashes = true` in `solve()` (M1, M2, M3, M13, M16) walks each plan as the fewest straight legs instead
(`tools/solutions/dash.mjs compileDash`): every leg the game walks straight (`Unit.planFrom`), every point unseen at
his real pace by the planner's own cone test and margins, chained without a halt; he stops only where the plan waits
for a gap, and where a leg can't be proven the rest of that plan is clicked as before. Measure a run's trails with
`node tools/solutions/trail.mjs mNN` (turns per 10 m, mean straight leg, orders per minute, halts; `--out` for
`tools/solutions/trail-plot.py`); `tests/m03-straightness.test.mjs` guards M3's.
