# Burn and collapse audit

## Pass 25 • 26 December 2026

The Hard mission inventory includes 30 campaign maps and the separate B00 scenario. Targets include explosive scenery, boats and equipment. Vehicle counts include guns and trains, some of which ignore a blast. Event vehicles appear separately. An inventory row is a test assignment. It does not certify a successful destruction or a satisfactory image.

For the visual survey use a fixed camera per object, check the intact scene, the first damaged frame, full burn, late burn and the remains after 67 seconds. Keep the baseline including obstructed views, then repeat any blocked pair from a clear direction. A simultaneous detonation tests visual stress. Isolated pairs establish which fire and which mesh belong to an object.

| Mission | Targets | Vehicles | Barrels | Event vehicles | Finding or next check |
| --- | ---: | ---: | ---: | ---: | --- |
| M00 | 1 | 0 | 0 | 0 | Fuel depot |
| M01 | 2 | 4 | 5 | 0 | Relay mast and tilted truck |
| M02 | 3 | 2 | 4 | 0 | Fuel beds, escaping truck, patrol boat |
| M03 | 2 | 1 | 0 | 1 | Dam lip and bunker |
| M04 | 6 | 8 | 0 | 0 | Villa behind trees, armour and motorcycle |
| M05 | 2 | 2 | 3 | 0 | Radar, autogyro and snow drifts |
| M06 | 4 | 1 | 0 | 1 | Check HQ approach, rail gun and half-track |
| M07 | 5 | 5 | 2 | 0 | Submarine berths and dockside buildings |
| M08 | 4 | 4 | 16 | 1 | Tank cluster, reservoir and truck |
| M09 | 6 | 4 | 4 | 1 | Terrace supported at full detail, check chips and tanks |
| M10 | 1 | 11 | 4 | 0 | Store cupola, tanks and parked aircraft |
| M11 | 10 | 4 | 7 | 0 | HQ and barracks repaired in pass 25. Check tanks, rigs and half-tracks |
| M12 | 0 | 1 | 0 | 0 | Car contact on the bridge |
| M13 | 4 | 6 | 2 | 1 | Quay tanks, vessels and truck |
| M14 | 6 | 7 | 3 | 0 | Casemates, elevated gun mounts, pillboxes and armour |
| M15 | 0 | 2 | 2 | 0 | Truck and boat |
| M16 | 1 | 6 | 0 | 0 | HQ seen through city blocks, parked cars |
| M17 | 0 | 2 | 3 | 0 | Train and covered truck |
| M18 | 1 | 3 | 1 | 0 | Pillbox and truck |
| M19 | 6 | 8 | 4 | 0 | Island roofs, raised guns and field vehicles |
| M20 | 6 | 7 | 4 | 0 | Office obscured by cliff, missile stands and vehicles |
| M21 | 5 | 2 | 0 | 0 | HQ partly screened by gate, bunkers and launcher trailers |
| B00 | 0 | 1 | 0 | 0 | Benchmark vehicle |
| E01 | 1 | 2 | 0 | 0 | Coupler and road vehicles |
| E02 | 0 | 3 | 0 | 0 | Vans and gun mount |
| E03 | 1 | 1 | 0 | 0 | Mast and ferry |
| E04 | 1 | 3 | 0 | 0 | Summit hut stays intact above the blast, lorry contact |
| E05 | 0 | 1 | 0 | 0 | Mole emplacement |
| E06 | 0 | 0 | 0 | 0 | No explosive target or vehicle at start |
| E07 | 0 | 6 | 0 | 0 | Pass vehicles and emplacement |
| E08 | 1 | 1 | 0 | 1 | Quay target, gun and extraction plane |
| Total | 79 | 108 | 64 | 6 | |

## M11 evidence

Both MS ruin exports lost their supporting walls but retained the floor and the window and door assemblies. The HQ terrace started 3.40 m above its local base, the southwest barracks slab 4.10 m. The HQ base itself is 6 m above sea level. The visual replacement uses that local datum and the original maps. The two roof fragments, cupola, broken perimeter, loose masonry and charred joists appear together at the damage tick. There is no interim stripped building, new solid or collapse timer.

- The triangle contact survey of all 60 ruined or destroyed library models at three detail levels is a screen for defects. Deliberate decal offsets, open water and raised foundations require review in context. A connected mesh can still look unsupported.
- At the original 35 mm contact tolerance with an 85 mm floor allowance, the two original full-detail ruins had 15 and 16 detached groups. All six repaired variants passed with 15 mm contact and a 5 mm floor allowance. With 2 mm contact the only offsets were the separate limewash patches, drawn 12 mm proud by the ruin kit.
- The original and repaired Firefox scenes use the same camera at (73.8, 8.2, 25.85), looking at (84.5, 8.85, 17.5) with a 43° field of view. The Medium full-burn frames used 149 and 123 draw calls. The retained controls and the Low tactical pair are in the local pass 25 gallery.

## Pass 26 • 26 December 2026

The extended baseline at 2fdc87c7 has 1,290 frames in five phases. These cover all 79 explosive targets, 64 barrels, 114 vehicles including the six event spawns, and the E06 starting scene as a negative control. All 31 maps loaded. The captures retain blocked views and the instance names, cameras and time of each observation. The browser probe triggers destruction directly to exercise the damage art. It can trigger mission loss.

Of 114 vehicle tests, 104 entered the destroyed state. The simulation supplied historical flip records for 69 of them, including 20 armoured vehicles, 34 other land vehicles, 12 watercraft and three aircraft. The old display applied those records about an arbitrary world axis. At 67 seconds 23 had a longitudinal axis with an absolute vertical component above 0.9. In 40 of the 54 land cases at least one rendered vertex was over a metre below the centre ground height. That height includes the local plateau or deck.

| Representative instance | Previous defect | Correction and remaining check |
| --- | --- | --- |
| M11 ht_n, ht_ours | Front end nearly upright. The lowest vertices were 2.08 and 2.13 m underground. | Armoured hulls rock and settle on their tracks. Scorch follows the ground at the 6 m plateau or valley. |
| M09 pz2 | Tank pitched vertically through the shed floor. | Preserve track support. Check small turret fittings separately. |
| M03 evac_truck, M08 truck_p | 2.42 and 2.33 m of penetration respectively. | Roll around the long axis. Check the separate broken parapet on M08. |
| M04 truck, M13 truck | The first side-rest trial put the weight of the lorry on the edge of its open door. | Set both burnt Blitz cab variants nearly shut at the hinge. Keep the fixed ground decal in place of the two stains in the rotating mesh. |
| M13 supply, M05 autogyro | Boat tilted almost vertically. Autogyro buried in its 16 m landing pad. | Keep the water rest and the aircraft undercarriage. Verify masts and propellers in the component audit. |

The 2 mm tick sweep is relative to a **flat suspension plane**. The game still uses its existing sampled suspension on slopes. The road silhouettes are cached per wreck and detail level. Checking the lowest point is necessary but cannot prove every part of a wreck is attached. The local audit retains the original frames and also flags disconnected parts for separate inspection.
