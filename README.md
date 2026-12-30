# SHADOW SIX

**[Play in your browser](https://jaher.github.io/shadow-six/)** · [Start training](https://jaher.github.io/shadow-six/?mission=m00) · [Watch a mission](https://jaher.github.io/shadow-six/?debug&walkthrough=m03) · [Browse all 31 maps](#mission-atlas)

<a href="https://jaher.github.io/shadow-six/?mission=m03"><img src="assets/ui/loading/m03.webp" width="32%" alt="Play Reverse Engineering · Eidfjord, Norway"></a> <a href="https://jaher.github.io/shadow-six/?mission=m15"><img src="assets/ui/loading/m15.webp" width="32%" alt="Play Paris Burning · Paris, France"></a> <a href="https://jaher.github.io/shadow-six/?mission=m10"><img src="assets/ui/loading/m10.webp" width="32%" alt="Play Operation Icarus · El Agheila, Libya"></a>

*Mission art from Norway, Paris and Libya. Choose a scene to play it.*

A live fence stands between the Sapper and a Norwegian dam. Send the Marine underwater. Steal a uniform for the Spy and cut the power while the guards look the other way. Leave the truck intact. It’s your ride home.

Command six specialists in a **real-time stealth tactics game** set during World War II. Plan a crossing from above, follow a commando over the shoulder or zoom into first person. Patrols keep moving as you switch views.

**29 campaign missions · 2 sandboxes · 30 guided walkthroughs · Keyboard, mouse and touch**

[![Continuous integration](https://github.com/jaher/shadow-six/actions/workflows/ci.yml/badge.svg?branch=master)](https://github.com/jaher/shadow-six/actions/workflows/ci.yml)
[![GitHub Pages](https://github.com/jaher/shadow-six/actions/workflows/pages.yml/badge.svg?branch=master)](https://github.com/jaher/shadow-six/actions/workflows/pages.yml)

> SHADOW SIX is an unofficial, non-commercial fan tribute to *Commandos: Behind Enemy Lines* (Pyro Studios / Eidos Interactive, 1998). It is not affiliated with, endorsed by or connected to Pyro Studios, Eidos, Square Enix or Kalypso Media. 'Commandos' is a trademark of its owner. No assets from the original game are used; all art, audio and code are original or CC0/redistributable (see [CREDITS.md](CREDITS.md)).

## Contents

[First mission](#first-mission) · [Mission atlas](#mission-atlas) · [Controls](#controls) · [Cameras and rifle scope](#cameras-and-rifle-scope) · [The squad](#the-squad) · [Stealth and equipment](#stealth-and-equipment) · [Graphics and sound](#graphics-and-sound) · [Walkthroughs and replays](#walkthroughs-and-replays) · [Local setup](#local-setup) · [Developer tools](#developer-tools) · [Credits and license](#credits-and-license)

## First mission

1. **Open [Sandbox](https://jaher.github.io/shadow-six/?mission=m00)** in a browser with WebGL 2. The training ground gives you the Green Beret, Sniper and Sapper, a lift bridge and a fuel depot. In the briefing, press Space to advance or Esc to skip ahead. Choose **Start Mission** on the map tour.
2. **Watch a sentry.** With no tool selected, click a guard or long-press him on touch. Watch where the cone sweeps before crossing. Shift-click or long-press the ground to check who can see that spot.
3. **Move one person.** Select the Green Beret with **1** or his portrait. Click or tap the ground to walk. Press **C** or use the stance button to crawl. You can order the other two while he moves.
4. **Save before committing.** Press **F8** for a quick save. For a separate save, press **Esc** or tap **Menu** and choose **Save Game**. Bring down the depot and get all three commandos to extraction. If the timing goes wrong, press **F9** to reload.

Transfer a save between browsers with **Save Game → Export** and **Load Game → Import**.

To start a campaign, [open the title screen](https://jaher.github.io/shadow-six/), create a profile or choose **No** to play as COMMANDO, then select **New Game → Single Player**. Pick **Behind Enemy Lines** or **Lights Out** and choose **Start Campaign**. Lights Out offers **Easy** and **Difficult**. Press **M** on the main menu for Mission Select to revisit unlocked missions. Training is also under **New Game → Tutorials**.

> **Direct links** skip mission selection. A win can still advance your active career. [Debug mode](#debug-mode) gives F8 and F9 different jobs.

## Mission atlas

Choose a **mission title** to play or **Watch** for a guided run. The [gameplay pictures](assets/ui/debug-thumbs/) come from the in-game level selector. **Art** opens each mission’s loading illustration. Each row highlights a goal and a detail to watch for. Check the mission objectives for the full list and the escape route.

[Behind Enemy Lines](#behind-enemy-lines) · [Lights Out](#lights-out) · [Sandboxes](#sandboxes) · [Historical storyboards](#historical-storyboards)

### Behind Enemy Lines

Twenty missions revisit the 1998 campaign. [Paris Burning](https://jaher.github.io/shadow-six/?mission=m15), an original mission, takes the fifteenth slot between Normandy and Compiègne. In campaign play you need the rank of **Captain** to enter Operation Valhalla. See the [mission ID guide](docs/MISSION-IDS.md) for the numbering.

| In the field | Mission and objective |
| --- | --- |
| <a href="assets/ui/debug-thumbs/m01.jpg"><img src="assets/ui/debug-thumbs/m01.jpg" width="480" alt="Antenna tower beside snowbound huts"></a> | **[M01 · Baptism of Fire](https://jaher.github.io/shadow-six/?mission=m01)** · [Watch](https://jaher.github.io/shadow-six/?debug&walkthrough=m01) · [Art](assets/ui/loading/m01.webp)<br>*Sola, Norway · Snow*<br>Destroy the relay station. The Marine starts alone on the eastern peninsula. |
| <a href="assets/ui/debug-thumbs/m02.jpg"><img src="assets/ui/debug-thumbs/m02.jpg" width="480" alt="Two fuel tanks in a fenced yard under a watchtower"></a> | **[M02 · A Quiet Blow-Up](https://jaher.github.io/shadow-six/?mission=m02)** · [Watch](https://jaher.github.io/shadow-six/?debug&walkthrough=m02) · [Art](assets/ui/loading/m02.webp)<br>*Stamsund, Norway · Snow*<br>Blow up the fuel depot and escape by truck. A patrol boat watches the river. |
| <a href="assets/ui/debug-thumbs/m03.jpg"><img src="assets/ui/debug-thumbs/m03.jpg" width="480" alt="Water pouring through the curved dam"></a> | **[M03 · Reverse Engineering](https://jaher.github.io/shadow-six/?mission=m03)** · [Watch](https://jaher.github.io/shadow-six/?debug&walkthrough=m03) · [Art](assets/ui/loading/m03.webp)<br>*Eidfjord, Norway · Snow*<br>Destroy the bunker and demolish the dam. An electric fence guards the power station. |
| <a href="assets/ui/debug-thumbs/m04.jpg"><img src="assets/ui/debug-thumbs/m04.jpg" width="480" alt="Gabled headquarters and a monument in the snow"></a> | **[M04 · Restore Pride](https://jaher.github.io/shadow-six/?mission=m04)** · [Watch](https://jaher.github.io/shadow-six/?debug&walkthrough=m04) · [Art](assets/ui/loading/m04.webp)<br>*Stokkan, Norway · Snow*<br>Destroy headquarters and board the patrol boat. Trains cross the inlet on a steel trestle. |
| <a href="assets/ui/debug-thumbs/m05.jpg"><img src="assets/ui/debug-thumbs/m05.jpg" width="480" alt="Radar dish above the cable car station"></a> | **[M05 · Blind Justice](https://jaher.github.io/shadow-six/?mission=m05)** · [Watch](https://jaher.github.io/shadow-six/?debug&walkthrough=m05) · [Art](assets/ui/loading/m05.webp)<br>*Askøy, Norway · Snow*<br>Destroy the summit radar and fly out. A cable car climbs to the plateau. |
| <a href="assets/ui/debug-thumbs/m06.jpg"><img src="assets/ui/debug-thumbs/m06.jpg" width="480" alt="The Leopold gun on the railway"></a> | **[M06 · Menace of the Leopold](https://jaher.github.io/shadow-six/?mission=m06)** · [Watch](https://jaher.github.io/shadow-six/?debug&walkthrough=m06) · [Art](assets/ui/loading/m06.webp)<br>*Masi, Norway · Temperate*<br>Destroy the Leopold railway gun. A ruined log manor has an upper floor. |
| <a href="assets/ui/debug-thumbs/m07.jpg"><img src="assets/ui/debug-thumbs/m07.jpg" width="480" alt="Snowy piers and a lighthouse"></a> | **[M07 · Chase of the Wolves](https://jaher.github.io/shadow-six/?mission=m07)** · [Watch](https://jaher.github.io/shadow-six/?debug&walkthrough=m07) · [Art](assets/ui/loading/m07.webp)<br>*Arendal, Norway · Snow*<br>Sink both U-boats and row out to the buoy. The landing site overlooks a fishing village. |
| <a href="assets/ui/debug-thumbs/m08.jpg"><img src="assets/ui/debug-thumbs/m08.jpg" width="480" alt="Fuel tank at the edge of the village"></a> | **[M08 · Pyrotechnics](https://jaher.github.io/shadow-six/?mission=m08)** · [Watch](https://jaher.github.io/shadow-six/?debug&walkthrough=m08) · [Art](assets/ui/loading/m08.webp)<br>*Tell el Eisa, Egypt · Desert*<br>Destroy the oil store, fuel tanks and reservoir. Start among mud-brick ruins on the north-west plateau. |
| <a href="assets/ui/debug-thumbs/m09.jpg"><img src="assets/ui/debug-thumbs/m09.jpg" width="480" alt="Dish aerial and walled buildings in the desert"></a> | **[M09 · A Courtesy Call](https://jaher.github.io/shadow-six/?mission=m09)** · [Watch](https://jaher.github.io/shadow-six/?debug&walkthrough=m09) · [Art](assets/ui/loading/m09.webp)<br>*Bab el Qattara, Egypt · Desert*<br>Destroy the radio hut, aerial and weapons store. The Panzer crews sleep in their tanks. |
| <a href="assets/ui/debug-thumbs/m10.jpg"><img src="assets/ui/debug-thumbs/m10.jpg" width="480" alt="Aircraft parked on the raised airstrip"></a> | **[M10 · Operation Icarus](https://jaher.github.io/shadow-six/?mission=m10)** · [Watch](https://jaher.github.io/shadow-six/?debug&walkthrough=m10) · [Art](assets/ui/loading/m10.webp)<br>*El Agheila, Libya · Desert*<br>Free Captain McRae and destroy the bomb store. A Junkers Ju 52 waits on the airfield. |
| <a href="assets/ui/debug-thumbs/m11.jpg"><img src="assets/ui/debug-thumbs/m11.jpg" width="480" alt="Derricks and storage tanks near a tunnel"></a> | **[M11 · In the Soup](https://jaher.github.io/shadow-six/?mission=m11)** · [Watch](https://jaher.github.io/shadow-six/?debug&walkthrough=m11) · [Art](assets/ui/loading/m11.webp)<br>*Maradah, Libya · Desert*<br>Destroy four oil rigs and take the west road. An armoured half-track waits in the eastern valley. |
| <a href="assets/ui/debug-thumbs/m12.jpg"><img src="assets/ui/debug-thumbs/m12.jpg" width="480" alt="Mosque and domes overlooking the water"></a> | **[M12 · Up on the Roof](https://jaher.github.io/shadow-six/?mission=m12)** · [Watch](https://jaher.github.io/shadow-six/?debug&walkthrough=m12) · [Art](assets/ui/loading/m12.webp)<br>*Tunis, Tunisia · Desert*<br>Free the Informer and get him to the quay. A rooftop route leads to the mosque. |
| <a href="assets/ui/debug-thumbs/m13.jpg"><img src="assets/ui/debug-thumbs/m13.jpg" width="480" alt="Battleship at the quay"></a> | **[M13 · David and Goliath](https://jaher.github.io/shadow-six/?mission=m13)** · [Watch](https://jaher.github.io/shadow-six/?debug&walkthrough=m13) · [Art](assets/ui/loading/m13.webp)<br>*Le Havre, France · Coast*<br>Torpedo the battleship and destroy the fuel tanks. A small submarine lies in the docks. |
| <a href="assets/ui/debug-thumbs/m14.jpg"><img src="assets/ui/debug-thumbs/m14.jpg" width="480" alt="Gun emplacement overlooking a mined beach"></a> | **[M14 · D-Day Kick Off](https://jaher.github.io/shadow-six/?mission=m14)** · [Watch](https://jaher.github.io/shadow-six/?debug&walkthrough=m14) · [Art](assets/ui/loading/m14.webp)<br>*La Rivière, Normandy · Coast*<br>Destroy four coastal guns and escape by boat. A diagonal ridge splits the island. |
| <a href="assets/ui/debug-thumbs/m15.jpg"><img src="assets/ui/debug-thumbs/m15.jpg" width="480" alt="The foot of the Eiffel Tower beside the Champ de Mars"></a> | **[M15 · Paris Burning](https://jaher.github.io/shadow-six/?mission=m15)** · [Watch](https://jaher.github.io/shadow-six/?debug&walkthrough=m15) · [Art](assets/ui/loading/m15.webp)<br>*Paris, France · Temperate*<br>Disable the Eiffel Tower jammer and stop the bridge demolitions. The great bell of Notre-Dame is part of the signal. |
| <a href="assets/ui/debug-thumbs/m16.jpg"><img src="assets/ui/debug-thumbs/m16.jpg" width="480" alt="Mansard roofs and the walled garden"></a> | **[M16 · The End of the Butcher](https://jaher.github.io/shadow-six/?mission=m16)** · [Watch](https://jaher.github.io/shadow-six/?debug&walkthrough=m16) · [Art](assets/ui/loading/m16.webp)<br>*Compiègne, France · Temperate*<br>Eliminate Helmut Schleper and destroy his headquarters. A morning walk takes him through the garden. |
| <a href="assets/ui/debug-thumbs/m17.jpg"><img src="assets/ui/debug-thumbs/m17.jpg" width="480" alt="A steel bridge spanning the island"></a> | **[M17 · Stop Wildfire](https://jaher.github.io/shadow-six/?mission=m17)** · [Watch](https://jaher.github.io/shadow-six/?debug&walkthrough=m17) · [Art](assets/ui/loading/m17.webp)<br>*Liège, Belgium · Temperate*<br>Stop four engineers before any can fire a charge. Four charges threaten the Maas bridge. |
| <a href="assets/ui/debug-thumbs/m18.jpg"><img src="assets/ui/debug-thumbs/m18.jpg" width="480" alt="Watchtower and prison compound"></a> | **[M18 · Before Dawn](https://jaher.github.io/shadow-six/?mission=m18)** · [Watch](https://jaher.github.io/shadow-six/?debug&walkthrough=m18) · [Art](assets/ui/loading/m18.webp)<br>*Alsace, France · Temperate*<br>Free Claude Gilbert and four fellow prisoners. A sliding bridge spans the gorge. |
| <a href="assets/ui/debug-thumbs/m19.jpg"><img src="assets/ui/debug-thumbs/m19.jpg" width="480" alt="A bridge over the river island"></a> | **[M19 · The Force of Circumstance](https://jaher.github.io/shadow-six/?mission=m19)** · [Watch](https://jaher.github.io/shadow-six/?debug&walkthrough=m19) · [Art](assets/ui/loading/m19.webp)<br>*Liège, Belgium · Temperate*<br>Plant charges at three points on the Maas bridge. The explosives are on the island below. |
| <a href="assets/ui/debug-thumbs/m20.jpg"><img src="assets/ui/debug-thumbs/m20.jpg" width="480" alt="Rockets on three launch pads"></a> | **[M20 · Frustrate Retaliation](https://jaher.github.io/shadow-six/?mission=m20)** · [Watch](https://jaher.github.io/shadow-six/?debug&walkthrough=m20) · [Art](assets/ui/loading/m20.webp)<br>*Oldenburg, Germany · Temperate*<br>Destroy three V2 rockets and row downstream. A mine railway runs through the coal works. |
| <a href="assets/ui/debug-thumbs/m21.jpg"><img src="assets/ui/debug-thumbs/m21.jpg" width="480" alt="Valhalla gatehouse and towers"></a> | **[M21 · Operation Valhalla](https://jaher.github.io/shadow-six/?mission=m21)** · [Watch](https://jaher.github.io/shadow-six/?debug&walkthrough=m21) · [Art](assets/ui/loading/m21.webp)<br>*Gundelfingen, Germany · Temperate*<br>Destroy the castle headquarters and both V2s. A wall walk circles the octagonal fortress. |

### Lights Out

A separate career starts at Major. Eight original missions follow a hunt for intelligence across wartime Europe. Prisoners, stolen papers and the people you escort matter as much as the targets you destroy.

| In the field | Mission and objective |
| --- | --- |
| <a href="assets/ui/debug-thumbs/e01.jpg"><img src="assets/ui/debug-thumbs/e01.jpg" width="480" alt="Round stone houses flanking the track"></a> | **[E01 · Dry Stone](https://jaher.github.io/shadow-six/?mission=e01)** · [Watch](https://jaher.github.io/shadow-six/?debug&walkthrough=e01) · [Art](assets/ui/loading/e01.webp)<br>*Valle d’Itria, Italy · Temperate*<br>Capture Hauptmann Steinmetz alive and put him in the lorry. Dry-stone walls divide the olive groves. |
| <a href="assets/ui/debug-thumbs/e02.jpg"><img src="assets/ui/debug-thumbs/e02.jpg" width="480" alt="Floodlit palazzo at night"></a> | **[E02 · Curfew](https://jaher.github.io/shadow-six/?mission=e02)** · [Watch](https://jaher.github.io/shadow-six/?debug&walkthrough=e02) · [Art](assets/ui/loading/e02.webp)<br>*Naples, Italy · Temperate*<br>Free Captain Hollis from the palazzo cellar. The exit is the aqueduct cistern on Via Alta. |
| <a href="assets/ui/debug-thumbs/e03.jpg"><img src="assets/ui/debug-thumbs/e03.jpg" width="480" alt="Striped circus arena"></a> | **[E03 · Winter Quarters](https://jaher.github.io/shadow-six/?mission=e03)** · [Watch](https://jaher.github.io/shadow-six/?debug&walkthrough=e03) · [Art](assets/ui/loading/e03.webp)<br>*Dolní Lhota, Bohemia · Temperate*<br>Recover the key-table binder from the riding hall. Watch for loose lions in the circus ring. |
| <a href="assets/ui/debug-thumbs/e04.jpg"><img src="assets/ui/debug-thumbs/e04.jpg" width="480" alt="Coal mine and freight train"></a> | **[E04 · Black Rain](https://jaher.github.io/shadow-six/?mission=e04)** · [Watch](https://jaher.github.io/shadow-six/?debug&walkthrough=e04) · [Art](assets/ui/loading/e04.webp)<br>*Puits Sainte-Barbe, Lorraine · Temperate*<br>Take the bearing archive and destroy the two direction-finding lorries. A direction-finding hut stands on the spoil heap. |
| <a href="assets/ui/debug-thumbs/e05.jpg"><img src="assets/ui/debug-thumbs/e05.jpg" width="480" alt="Drawbridge at the fortress"></a> | **[E05 · Cold Iron](https://jaher.github.io/shadow-six/?mission=e05)** · [Watch](https://jaher.github.io/shadow-six/?debug&walkthrough=e05) · [Art](assets/ui/loading/e05.webp)<br>*Hammerø, Denmark · Coast*<br>Reach Grethe Holm and raise the drawbridge. An ammunition hoist leads up from the harbour. |
| <a href="assets/ui/debug-thumbs/e06.jpg"><img src="assets/ui/debug-thumbs/e06.jpg" width="480" alt="Dock at the edge of the ice"></a> | **[E06 · Thin Ice](https://jaher.github.io/shadow-six/?mission=e06)** · [Watch](https://jaher.github.io/shadow-six/?debug&walkthrough=e06) · [Art](assets/ui/loading/e06.webp)<br>*Lütjenbrook, Germany · Snow*<br>Roll the sealed wagon over the link-span into the harbour. The escape route crosses sea ice. |
| <a href="assets/ui/debug-thumbs/e07.jpg"><img src="assets/ui/debug-thumbs/e07.jpg" width="480" alt="Snowbound lodge and cable car"></a> | **[E07 · White Out](https://jaher.github.io/shadow-six/?mission=e07)** · [Watch](https://jaher.github.io/shadow-six/?debug&walkthrough=e07) · [Art](assets/ui/loading/e07.webp)<br>*Hochjoch Pass, Austria · Snow*<br>Close the pass and take Major Vering alive. Trigger an avalanche or burn the tanker in the tunnel. |
| <a href="assets/ui/debug-thumbs/e08.jpg"><img src="assets/ui/debug-thumbs/e08.jpg" width="480" alt="Lamp-lit quayside and patrol boat"></a> | **[E08 · Lights Out](https://jaher.github.io/shadow-six/?mission=e08)** · [Watch](https://jaher.github.io/shadow-six/?debug&walkthrough=e08) · [Art](assets/ui/loading/e08.webp)<br>*Rüdeholm, Germany · Temperate*<br>Cut the generator and get Ansbach aboard alive. A Sunderland flying boat waits at the end of the pier. |

### Sandboxes

M00 is the playable training ground. B00 opens the expansion test ground in debug mode and has no scripted walkthrough.

| In the field | Mission and objective |
| --- | --- |
| <a href="assets/ui/debug-thumbs/m00.jpg"><img src="assets/ui/debug-thumbs/m00.jpg" width="480" alt="Lift bridge and fuel tank inside a brick wall"></a> | **[M00 · Sandbox](https://jaher.github.io/shadow-six/?mission=m00)** · [Watch](https://jaher.github.io/shadow-six/?debug&walkthrough=m00) · [Art](assets/ui/loading/m00.webp)<br>*Flanders training ground · Temperate*<br>Destroy the fuel depot and extract the whole team. A lift bridge controls the river crossing. |
| <a href="assets/ui/debug-thumbs/b00.jpg"><img src="assets/ui/debug-thumbs/b00.jpg" width="480" alt="Truck beside the training ground"></a> | **[B00 · BCD Sandbox](https://jaher.github.io/shadow-six/?debug&mission=b00)** · [Art](assets/ui/loading/b00.webp)<br>*Expansion test ground · Temperate*<br>Bring everyone to extraction. Try the drawbridge and the zoo. |

### Historical storyboards

<details>
<summary>Open the film archive and Paris map. These contain spoilers.</summary>

Each storyboard is a 4 × 4 contact sheet from a recorded playthrough. The [original film notes](https://github.com/jaher/shadow-six/blob/67fe9d03702db40a99339c3931b4cac69448ca52/README.md#mission-storyboards) include the timing, casualties and detection count for each run. The live walkthroughs above run the current game.

- **Training and Norway** · [M00](docs/screenshots/storyboards/m00.jpg) · [M01](docs/screenshots/storyboards/m01.jpg) · [M02](docs/screenshots/storyboards/m02.jpg) · [M03](docs/screenshots/storyboards/m03.jpg) · [M04](docs/screenshots/storyboards/m04.jpg) · [M05](docs/screenshots/storyboards/m05.jpg) · [M06](docs/screenshots/storyboards/m06.jpg) · [M07](docs/screenshots/storyboards/m07.jpg)
- **North Africa** · [M08](docs/screenshots/storyboards/m08.jpg) · [M09](docs/screenshots/storyboards/m09.jpg) · [M10](docs/screenshots/storyboards/m10.jpg) · [M11](docs/screenshots/storyboards/m11.jpg) · [M12](docs/screenshots/storyboards/m12.jpg)
- **Western Europe** · [M13](docs/screenshots/storyboards/m13.jpg) · [M14](docs/screenshots/storyboards/m14.jpg) · [M15 map](docs/screenshots/m15-overview.jpg) · [M16](docs/screenshots/storyboards/m16.jpg) · [M17](docs/screenshots/storyboards/m17.jpg) · [M18](docs/screenshots/storyboards/m18.jpg) · [M19](docs/screenshots/storyboards/m19.jpg) · [M20](docs/screenshots/storyboards/m20.jpg) · [M21](docs/screenshots/storyboards/m21.jpg)

The [earlier reference set](verify/reference/README.md) catalogues action and scenery frames. See [Film a mission](#film-a-mission) to record another route.

</details>

## Controls

These are the default bindings. On macOS, Command also works for Ctrl shortcuts. Use **Options → Controls → Keyboard** to review your bindings.

| Action | Default controls |
| --- | --- |
| Select a commando | Click the person or portrait, or press **1–6**. **0** clears the selection.<br>*Touch* · Tap the person or portrait. |
| Select a group on the map | Ctrl-click to add or remove a member. Drag a box with the **right** mouse button. When operating a mounted weapon, Ctrl-click fires instead.<br>*Touch* · Long-press a friendly to add or remove them. |
| Walk or run | Click the ground to walk. Double-click to run.<br>*Touch* · Tap to walk, double-tap to run. |
| Walk directly | Hold the arrow keys with one visible commando selected and no tool active. Release to stop.<br>*Touch* · Tap a destination. |
| Crawl or stand | **C** to crawl, **S** to stand on the tactical map.<br>*Touch* · Tap the stance button beside the hand. |
| Check vision | Click a guard to toggle the cone. Shift-click a guard to isolate it or the ground to check a point.<br>*Touch* · Long-press the guard or the ground. Or tap the eye button, then your target. |
| Use equipment | Choose an item in the knapsack or use its key, then click a target when prompted. **H** selects the hand.<br>*Touch* · Tap the item, then its target. |
| Cancel | Right-click to put an item away or end the current context action. **Esc** cancels targeting or opens the menu.<br>*Touch* · Tap **Cancel** when shown. |
| Move the map | Middle-drag or move to an enabled screen edge. **Home** centres the selection.<br>*Touch* · Drag to pan. |
| Rotate the map | Hold **,** or **.**<br>*Touch* · Twist two fingers or hold **Turn**. |
| Zoom | Mouse wheel, **+** or **−**. **Backspace** or numpad <kbd>*</kbd> returns to 1×.<br>*Touch* · Spread or pinch two fingers. |
| Help and layout | **F1** opens help. **Tab** swaps the knapsack side. **Ctrl+B** opens notes.<br>*Touch* · Use the help and notes buttons. |
| Pause, save and load | **P** pauses. **F8** / **F9** or **Ctrl+S** / **Ctrl+L** quick save and load in normal play.<br>*Touch* · Open **Menu** for saves and options. |

**F2–F7** select one to six views. Click a pane to make it active. Alt-click a commando, guard or vehicle to follow it, then Alt-click the ground to stop tracking. The arrows pan when a group is selected or the screen is split. To pan with one commando selected, hold **Alt** before pressing an arrow. Clicking a destination takes over from held movement keys. On touch, the first tap on a moving map stops the pan.

By default, pause also stops orders and sight checks. Enable **Active Pause** in Options to plan while the clock is stopped.

## Cameras and rifle scope

### From the map to first person

1. Return to one view with **F2**. While the game is running, select **one commando on foot**.
2. Zoom past the final tactical step, normally **2×**, to move over the shoulder.
3. Let the view settle for about half a second, then give it **one more zoom-in step**. On touch, lift both fingers before spreading again.
4. Right-drag or swipe to look. With the tool cursor clear, use **WASD** or the arrows to walk. You can still click or tap to move and use items.
5. Zoom out once for shoulder view, then again for the map.

**In both close views, WASD takes priority over equipment shortcuts.** S moves back. Use the stance control to stand, and choose tools such as cutters, the detonator or diving gear from the knapsack.

### Take a Sniper shot

Select **2**, then equip the rifle with **R** in Behind Enemy Lines or **E** in Lights Out. The tactical map uses a targeting cursor. In a settled shoulder view, the Sniper raises a **2×** sight. First person brings the eyepiece closer and increases magnification to **2.32×**.

Aim at a guard and check the range. If the glass darkens or you see **NO SHOT**, check cover, range and whether the rifle is reloading. Click or tap a target within **45 m**. The Sniper kneels for **0.6 seconds** before firing. Guards can see him as easily as a standing commando during that time. Allow half a second for the bolt after a shot. A round can also ignite a fuel drum. On eligible shots, the **bullet camera** follows the round to impact and returns to your previous view.

<details>
<summary>Bullet cam · When does the camera follow the round?</summary>

Use the Sniper’s rifle in a **single view** with effects available and **Reduced Motion** off. It can start from the tactical map as well as either close view. The camera shows a shot the game has already resolved. Other weapons, including the Driver’s rifle, keep their normal view.

The lead-in requires a target more than 1.5 m from the Sniper. The flight needs at least 1 m from muzzle to impact and a usable direction. A conflicting camera move or an interrupted shot can suppress it. In a replay, leave camera tracking on. Free camera and turbo skips suppress the flight.

Zoom, press an arrow key or use WASD to interrupt the flight. Clicking or tapping the game view also interrupts it and can issue an order.

</details>

## The squad

<a href="https://jaher.github.io/shadow-six/?mission=m02"><img src="assets/portraits/green_beret/idle_256.jpg" width="16%" alt="1 · Green Beret in A Quiet Blow-Up"></a><a href="https://jaher.github.io/shadow-six/?mission=m11"><img src="assets/portraits/sniper/idle_256.jpg" width="16%" alt="2 · Sniper · In the Soup"></a><a href="https://jaher.github.io/shadow-six/?mission=m13"><img src="assets/portraits/marine/idle_256.jpg" width="16%" alt="3 · Marine in David and Goliath"></a><a href="https://jaher.github.io/shadow-six/?mission=m03"><img src="assets/portraits/sapper/idle_256.jpg" width="16%" alt="4 · Sapper in Reverse Engineering"></a><a href="https://jaher.github.io/shadow-six/?mission=m10"><img src="assets/portraits/driver/idle_256.jpg" width="16%" alt="5 · Driver in Operation Icarus"></a><a href="https://jaher.github.io/shadow-six/?mission=m15"><img src="assets/portraits/spy/idle_256.jpg" width="16%" alt="6 · Spy in Paris Burning"></a>

Choose a portrait above to play a mission with that specialist. The number keys select them in the same order, left to right. Each mission supplies its own team and ammunition. The table shows tactical shortcuts when the corresponding item is available.

| Specialist | Tactical shortcuts |
| --- | --- |
| **1 · Green Beret**<br>Jerry “Tiny” McHale | *Behind Enemy Lines* · **X** knife · **Q** place decoy · **I** toggle it · **F** shovel<br>*Lights Out* · **X** knock out · **W** knife · **G** place decoy · **I** toggle · **F** shovel · **J** handcuffs |
| **2 · Sniper**<br>Sir Francis T. “Duke” Woolridge | *Behind Enemy Lines* · **R** sniper rifle · **K** first aid<br>*Lights Out* · **E** sniper rifle · **K** first aid |
| **3 · Marine**<br>James “Fins” Blackwood | *Behind Enemy Lines* · **D** dive · **J** harpoon · **T** raft · **X** knife<br>*Lights Out* · **D** dive · **E** harpoon · **N** raft · **W** knife |
| **4 · Sapper**<br>Thomas “Inferno” Hancock | *Behind Enemy Lines* · **J** trap · **W** cutters · **B** charge · **A** detonator · **E** grenade<br>*Lights Out* · **W** trap · **J** cutters · **B** charge · **A** detonator · **E** grenade |
| **5 · Driver**<br>Sid “Tread” Perkins | *Behind Enemy Lines* · **M** submachine gun · **K** first aid<br>*Lights Out* · **X** club · **W** submachine gun · **E** Lee-Enfield rifle · **K** first aid |
| **6 · Spy**<br>René “Spooky” Duchamp | *Behind Enemy Lines* · **U** uniform · **D** distract · **L** lethal injection · **K** first aid<br>*Lights Out* · **U** uniform · **D** distract · **W** lethal injection · **X** chloroform · **J** handcuffs · **T** take uniform · **K** first aid |

**Shared equipment.** The standard pistol is **G** in Behind Enemy Lines and **Q** in Lights Out. It reaches 13.5 m. Right-click or tap Cancel to put it away before moving again. Use **H** to pick up compatible items. Pistols, the harpoon and injections have unlimited uses. Check the knapsack for remaining charges, grenades, rifle rounds and submachine gun bursts.

**First aid.** In Behind Enemy Lines the Driver carries a six-dose kit. In his absence it goes to the Spy or, if both are away, to the Sniper. In the training ground the Sniper carries it. Lights Out can issue multiple kits with different counts. See the [equipment list](src/items.js).

**Guest keys.** In Behind Enemy Lines, **7** selects the first living guest and **8** selects everyone. In Lights Out, **7** selects Tonino Esposito and **8** selects Grethe “Lark” Holm when present. Tonino can throw stones. Grethe can draw attention with **D** for small talk and use her pocket pistol with **Q**.

**Captives in Lights Out.** Try this in the [expansion sandbox](https://jaher.github.io/shadow-six/?debug&mission=b00) or [watch the bridge keeper](https://jaher.github.io/shadow-six/?debug&walkthrough=e05) in E05.

1. Select the Green Beret or Spy. Press **X** and click an unsuspecting sentry, then **J** and click him again. On touch, choose **Knock out**, then the **handcuffs** on the pack.
2. Press **R** or tap **Control** and choose the dashed blue circle. The cuffed soldier stands. Keep him in sight and within 13.5 metres.
3. Press **R** or tap **Order** for each destination. A gold diamond marks nearby machinery he can work. Choose another soldier to attempt a distraction, or use **D** in tactical view. Think about which way the sentry will turn. If he spots your commando, the captive can break free and raise the alarm.
4. With the cursor clear, press **Esc** or tap **Release**. The soldier stays cuffed. You can also choose **Order** and tap the solid blue circle.

**Distractions and disguises.** Throw a stone with **Y** or a cigarette pack with **V** when available. Use **H** on a fallen soldier to take his pack if he has one. The Spy can take a uniform from an unconscious or bound soldier. Rank affects who will accept the disguise.

## Stealth and equipment

Watch the **near band** of a guard’s cone. Crawling can get you across the far band, but a guard can still see you up close. Check the return leg of a patrol before leaving a body behind. A quiet takedown can still raise the alarm when the next man rounds the corner. Footprints in snow can give you away, and alarms can bring reinforcements.

| Problem | What to try |
| --- | --- |
| A patrol keeps turning back | Face away from the patrol route and set the Green Beret’s decoy just in front of him. Leave it silent until the patrol returns. Switch it on from cover, then slip past or lead a guard onto the Sapper’s trap. With **H**, the Green Beret can recover the decoy and the Sapper can pick up his trap. |
| The route passes a cliff or open snow | The Green Beret can climb marked routes when he has his hands free. Right-click partway up to hang. With the shovel, he can hide under snow or sand. |
| A guard watches the crossing | Get the Spy into uniform out of sight. Start a conversation to hold the guard’s attention while the others cross. Check nearby cones first. |
| The bridge is covered | The Marine can dive in the shallows or from a boat and remove his gear in the shallows. A guard who sees him dive can keep watching. His silent harpoon reaches 9 m and he surfaces to fire. Launch the raft at the bank and have him row. |
| There’s a vehicle or gun emplacement | Select the appropriate operator and click to board. Put the Driver at the wheel of a land vehicle. With a mounted weapon under your control, Ctrl-click a target to fire. |
| Wire blocks the way | Cut the power before sending the Sapper. Live wire shocks him and reinforced fences resist his cutters. An opening in ordinary wire lets the team through on foot. |
| A charge looks misplaced | Look for a marked demolition point. The usual fuse is 10 seconds. M04 gives you 7.5 seconds. E01 gives you four minutes on Difficult or five on Easy. The detonator fires the **oldest** waiting remote charge. With charge recovery enabled, select the Sapper and use **H** to take one back before it goes off. |
| You need to clear a body | Use **H** to carry a body with the Green Beret or Spy. The Green Beret can also move a fuel drum. With dragging enabled, use **Shift+H** to drag a body or lower a shoulder load. The other four drag the body directly. Choose **Put Down** to release it. |

In [Reverse Engineering](https://jaher.github.io/shadow-six/?debug&walkthrough=m03), follow the decoy by the path, the clothesline behind the eastern camp and the switch in the administration block. The Sapper needs the others to clear his route to the dam.

### Rules and rescue

Choose **Options → Game Preferences → Rules**. Set the rules before starting a mission. Loading a save restores its rules.

- **Shadow Six** lets every commando drag bodies. A hit can make a carrier drop the load. A downed teammate has 60 seconds before bleeding out. Select the kit carrier, press **K** and click the casualty. The casualty’s bleed-out timer stops during the four-second revival. A further hit can kill a downed commando. Guards can hear someone running, especially on hard surfaces. Enable **Noise Rings** to see how far the sound travels.
- **Classic 1998** keeps movement silent and reserves body handling for the Green Beret and Spy. The Sapper cannot recover a planted charge. Losing a commando fails the mission.
- **Custom** lets you change individual rules, including whether displaced bodies and cover affect patrols and routes. See the [body mechanics notes](docs/bodies-design.md).

## Graphics and sound

Use a current browser with **WebGL 2** and graphics acceleration. Chrome, Edge and Firefox are good starting points. On a phone or integrated GPU, start with [Low](https://jaher.github.io/shadow-six/?preset=low) and raise quality if there’s headroom. The game also offers Medium, High and Ultra. If the browser can’t create a graphics context, close other 3D tabs, check hardware acceleration and choose **Try Again**.

[Graphics setup](https://jaher.github.io/shadow-six/?graphics) lets you choose a GPU preference and preset before loading. You can reopen it from **Options → Video Options → Restart in Graphics Setup** on the title screen. The browser decides which GPU is available. The optional WebGPU check only tests support. The game renders in WebGL 2.

- **Out in the field.** Look for the footprints a patrol leaves in Norwegian snow and the wake a boat trails on the Seine. The three.js renderer combines physically based materials with moving water, wind in trees and flags, shadows, smoke and explosions. Reflections and fine detail depend on the map and preset. Normal and roughness maps bring out grain, pitting and wear in the light. Look for soft shadows at the base of a wall and haze across the Paris skyline. See the [renderer checklist](docs/renderer-checklist.md), [water](docs/water-pipeline.md) and [effects](docs/vfx-pipeline.md).
- **Up close.** Look down as the Sapper places a trap or cuts wire. The close views let you watch the hands meet the equipment and the tool meet the ground or fence. The [talking portraits](docs/talking-portraits.md) in the interface move in sync with the squad’s spoken lines. See [character rendering](docs/human-rendering.md).
- **At the briefing.** Press **N** to toggle [newsreel narration](docs/narration.md). In **Options**, open **Sound Volume** for the music, effects, voices, narration and ambience controls. **Suspense** responds to alarms. **Classic 1998** keeps only the opening and closing musical cues.
- **For readability.** Under **Accessibility**, adjust text size, contrast, subtitles, reduced motion, film grain and vignette. Game Preferences also controls cone tinting, blood effects and historical or neutral insignia.

## Walkthroughs and replays

Each **Watch** link in the [atlas](#mission-atlas) runs a guided solution in the game. All 29 campaign missions and the training ground have a walkthrough and a solution replay. In debug mode, press **F8** for a walkthrough or **F9** for a solution replay. Both start from a fresh mission and issue player orders. They ignore debug advantages such as invulnerability or a larger squad.

| Action | F8 walkthrough and F9 replay |
| --- | --- |
| Best for | **F8** · See why a move works. The camera follows the action and captions describe the plan.<br>**F9** · Study the orders, then take over the squad yourself. |
| Pause | **F8** · Space<br>**F9** · **P** |
| Speed | **F8** · **1–4** choose ½×, 1×, 2× or 4×. **5** or **A** toggles Auto. **W** toggles wait skipping, on by default.<br>**F9** · Choose 1×, 2×, 4× or 8× on the bar. |
| Find a step | **F8** · **L** lists chapters. **B** goes back or restarts the current step. **N** advances. **C** toggles captions.<br>**F9** · Open **Steps** to jump. Going backwards reloads the mission and advances to the chosen step. |
| Move the camera | **F8** · **F** switches between the director and free camera.<br>**F9** · **Cam** toggles tracking. |
| Stop | **F8** · **Esc** during playback returns to the debug menu.<br>**F9** · **Esc**, **Stop** or **F9** hands you control at the current point. |

Use **H** to hide the walkthrough controls. With the director on, **←** or **→** seeks one second. Hold Shift to seek ten. For recording, try a [walkthrough without the debug display](https://jaher.github.io/shadow-six/?debug=clean&walkthrough=m03).

Esc closes an open chapter or step list first. At the walkthrough title it starts playback.

[Watch the dam mission at 1×](https://jaher.github.io/shadow-six/?debug&walkthrough=m03&speed=1) to study a patrol’s timing. In normal play F8 and F9 remain quick save and quick load.

## Local setup

Use **Node.js 24** and npm in the repository root. For development, serve the source directly.

```sh
npm ci
npm run serve
```

Open [localhost:8080](http://localhost:8080/). For the production layout, stop the development server and run the following commands.

```sh
npm run build
npm run serve:dist
```

Open [localhost:8080/shadow-six/](http://localhost:8080/shadow-six/). The [build](tools/build/build.mjs) bundles the code, selects runtime assets and checks the 950 MB site budget. That budget covers the site as a whole. Mission downloads vary with the map, graphics preset and browser cache.

### Launch options

Combine switches with `&`, for example [Paris on Low](https://jaher.github.io/shadow-six/?mission=m15&preset=low).

| Query | Effect |
| --- | --- |
| `?mission=m01` | Go straight to the specified map. Use the IDs in the [atlas](#mission-atlas) in lowercase. |
| `?preset=low` | Select `low`, `medium`, `high` or `ultra`. |
| `?graphics` | Show graphics setup for this launch. |
| `?renderer=auto` | Prefer high performance. Use `webgl2` for the system preference or `low-power` to prefer power savings. |
| `?debug` | Open [Debug Level Select](https://jaher.github.io/shadow-six/?debug). `?debug=cones` also shows every vision cone. |
| `?debug` plus `&walkthrough=m03` | Open the walkthrough title card. Add `&speed=4` for 4× or leave it on Auto. |
| `?test=1` | Start with a manual clock. This takes priority over `?mission`. See the console example below. |

To test a specific moment, open `?test=1` and run this in the browser console.

```js
await window.__gameReady
await window.__game.loadMission('m00')
window.__game.start()
window.__game.advance(1)
```

### Caching and offline play

The [session cache](src/engine/asset-cache.js) keeps decoded art in memory for restarts and releases unused data between missions. The web build uses a [service worker](tools/build/sw.mjs) to retain downloaded assets by content hash across visits. Code and HTML try the network first. Playing a mission fills its cache. Other missions download when you open them. The browser may evict data, so check that the desired map loads before relying on offline play. **Options → Clear Cached Game Data** clears cached downloads. The development server runs without the worker. See [asset caching](src/engine/offline-cache.js).

## Developer tools

### Debug mode

[Open the level selector](https://jaher.github.io/shadow-six/?debug) or [load a particular mission](https://jaher.github.io/shadow-six/?debug&mission=m05). Use the arrows and Enter, or select a thumbnail. Esc returns to the title. The selector remembers preferences locally, including whether to skip the briefing. For inspection you can change the squad, enemy awareness, invulnerability, camera, speed, lighting and wind.

| Shortcut | During a debug mission |
| --- | --- |
| **F10** | Return to level select. |
| **Page Up / Page Down** | Load the previous or next map. |
| **Ctrl+R** | Restart the current mission. |
| **F11** | Toggle the performance display. |
| **F8 / F9** | Start the guided walkthrough or solution replay. |

The performance display reports mean, p95 and worst frame times over two seconds. Use its 15-second graph to locate spikes. It also shows main-thread and render CPU times, input latency through CPU frame submission, draw calls, triangles and estimated graphics memory. Render CPU measures the work of submitting the scene. GPU execution, compositing and display latency need separate measurement.

### Film a mission

Recording requires a GPU, Chromium, the installed development dependencies and FFmpeg with libx264 and AAC support. This command films the first Norway mission.

```sh
node tools/solutions/film-mission.mjs m01 --sheet
```

The tool records the solution, mixes the in-game sound and checks the output. Look for `FILM_RESULT` and a successful exit. The default output is `../commandos-shots/videos/m01.mp4` with `m01-sheet.jpg` beside it. Use `--videos <dir>` to change the destination, `--ffmpeg <path>` to select a binary or `--keep-frames` to retain the stills. Keep captures outside the repository. See the [film guide](docs/mission-videos.md) for shot selection, captions and audio.

To author a replay, add `<id>.solution.mjs` in [tools/solutions](tools/solutions/) with `solve(D, ctx)` and `STAGES`. Add `<id>.walkthrough.mjs` for chapters and camera cues. The [catalogue](src/debug/solutions.js) discovers the files from the development server’s `tools/solutions/?ls` endpoint. The production build packages the catalogue for static hosting. See the [order driver](tools/solutions/driver.mjs) and [walkthrough format](docs/walkthrough-format.md).

### Tests and deployment

```sh
npm run test:unit
node tools/solutions/navcache.mjs --check all
npm test
SS_DIST=1 node tests/run.mjs webbuild
```

The final two commands run the game’s browser test suites. The navigation check also needs a browser for the missions that measure their scenery. Provide a Chromium installation compatible with the [harness](tests/harness.mjs) and build the web target before the last command. Set `CHROME` to the Chromium executable if needed. Run one browser job at a time. For a focused run use `node tests/run.mjs <pattern>`. Add `--headed` to see the browser or `--swiftshader` for software rendering.

Read the [contributor checklist](AGENTS.md) before making changes. Run `tools/ci/check.sh` before each commit and push. By default it checks the committed tree at HEAD. Use `--tree <dir>` for a separate exported candidate. The check covers the build, Pages validation and four unit-test shards. [CI](.github/workflows/ci.yml) checks pushes and pull requests. [Pages](.github/workflows/pages.yml) publishes the built site from `dist/`.

<details>
<summary>Code map and performance tools</summary>

- [Architecture](docs/ARCHITECTURE.md) and [progress log](docs/PROGRESS.md) explain the interfaces and recent changes.
- [Startup](src/main.js), the [game loop](src/game.js) and [configuration](src/config.js) connect the simulation to the [engine](src/engine/) and [touch input](src/input/).
- [Mission catalogue](src/missions/), [abilities](src/abilities/), [entities](src/entities/), [physics](src/physics/), [world](src/world/) and [AI](src/ai/) define the encounters.
- [Art](src/art/), [rendering](src/render/), [sound](src/audio/) and [interface](src/ui/) present them. [Debug tools](src/debug/) drive the walkthroughs.
- On a built site, `node tools/perf/measure-web-start.mjs` measures a cold start under network throttling. `node tools/perf/measure-restart.mjs` measures repeat loads.

</details>

## Credits and license

Gonzo Suárez and Pyro Studios created *Commandos: Behind Enemy Lines*. Eidos Interactive published it in 1998. SHADOW SIX is an independent fan project.

The project uses three.js, original models and procedural artwork, CC0 material from Poly Haven and ambientCG, public-domain wartime photographs, recorded and synthesised sound, and fonts under the SIL Open Font License and Apache 2.0. The mission illustrations were generated for this project with Higgsfield. Character portraits and animation use Z-Image-Turbo, JoyVASA and LivePortrait. Kokoro and Chatterbox supply synthesised voices. The squad’s faces came from written descriptions. No real person modelled for a portrait or supplied a character voice.

Original source code is available under the [MIT License](LICENSE). Assets and bundled libraries retain their individual terms. See [credits and provenance](CREDITS.md) and [vendor licenses](vendor/LICENSE).

[Back to the top](#shadow-six)
