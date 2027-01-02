# 230i: one iDrive 8 app for the BMW 230i (MGU Store)

One app for the iDrive head unit, installed through the [MGU Store](https://github.com/robertnisipeanu/mgu-store),
in a Neon / night look: deep black, blue-to-red edges and lit digits. The Home screen has the BMW M logo as its
background and tiles that open each page. The pages behind it have a look of their own, **Pit Wall** (1.1.12), so they
no longer look like the other apps built on the same kit.

Head unit only. Nothing here draws on the instrument cluster or touches a safety system.

![Home on the iDrive 8 screen](screenshots/idrive8-home.png)

![Drive on the iDrive 8 screen, in the Pit Wall look](screenshots/idrive8-drive.png)

![Settings on the iDrive 8 screen, in the Pit Wall look](screenshots/idrive8-settings.png)

## The Pit Wall look (the pages behind Home)

- **The whole screen on iDrive 8:** no kit header bar and no black sides. A menu of the pages runs down the left
  (Home, Lights, Modes, Drive, Car, Trips, Exhaust, Settings; the controller turns through it as through any button),
  and the page is scaled up into the rest of the screen, edge to edge. On iDrive 7 the page keeps the kit's tab row.
- **Its own lettering:** Barlow Semi Condensed (SIL OFL 1.1) in place of the kit's Ubuntu, small capitals for labels.
- **Its own parts:** dark panels with a small cut corner and a thin blue-to-red line down the left side, square
  buttons and choices, a fine-ticked rev dial with a red zone from the redline, thin bars on a scale, a framed gear.
- **Light to draw:** what stays the same (the panels, the dial's scale, the bars' scales, the menu) is drawn once into
  a layer the renderer keeps, as the kit does with its own panels; a Drive frame records fewer drawing words than 1.1.11.
- **Settings too (1.1.14):** on iDrive 8 the side menu's **Settings** (and Home's Settings button) open 230i's own
  Settings page across the whole screen: the settings six at a time on the left (a switch turns with a tap; a choice
  opens its values on the right), and on the right the pages: **Cluster Performance**, **Health**, **Trip summary**, **QR log: short**, the
  kit's **Stop all**, **QR log** and **Settings history**. Cluster Performance, Health, Trip summary and the short QR log open in the Pit
  Wall look with the side menu; the full QR log and Settings history open on the kit's own screen (`mc_settings.js`).
  On iDrive 7 the kit's Settings are as they were.
- Home and its background are as they were. `apps/m230i_cabin/mc_pitwall.js` has it
  all; the fonts are `apps/m230i_cabin/pitwall/` (made with `tools/make-pitwall-fonts.py`, packed by the build).

## Pages

- **Home**: the M logo background, Bo's car and its 230i badge top left, and a picture tile for each page, across the whole screen. On
  iDrive 8 Home has no header bar at all: it draws up to the head unit's status bar, with its own **Settings**
  button. A tile opens its page, and every page has the side menu (iDrive 8; the tabs elsewhere), **Home** first. The **Exhaust** tile shows the flap's
  state, and once the flap is switched on (Exhaust page) it has **Open** and **Car's own** under it.
- **Lights**: two parts on one tab, **Interior** and **Exterior** (the switch top right). Interior: ambient light in any colour, upper and lower lights, brightness, effects (solid, breathe,
  rainbow, fade, wave) and an M split. Nothing reaches the lights until you press
  **Let 230i change the lights** and then **Confirm**.
- **Modes**: a light colour for each driving mode (Sport, Comfort, Eco Pro, Adaptive).
- **Drive**: revs, speed, gear, oil and coolant, a warm-up rev guide and g forward and sideways, at 60 fps.
- **Car**: range, fuel, tyre pressures against the car's targets, 12 V battery, outside temperature.
- **Trips**: each drive's distance, time, average and top speed, peak g and warm-up time.

- **Exhaust**: the exhaust flap Open, Closed, back to the car's own control, or following the driving mode
  (Sport open, Comfort and Adaptive the car's own, Eco Pro closed). Nothing reaches the car until you press
  **Let 230i move the exhaust flap** and then **Confirm**. See [Exhaust flap](#exhaust-flap).
- **Lights > Exterior**: a light sequencer for the outside lights, made for the G42 230i: six sequences of 16 beats on the
  G42's lights (tap a cell to switch a light in that beat; **Clear** starts your own from an empty grid, and a
  sequence you change is named Mine 1 to 6, kept across starts), effects, and your 230i from above with its own lamps.
  **Check my lights** flashes each of the body controller's 11 light functions once, parked, and keeps only the ones
  your car takes. It plays only parked (in P, standing still), with the page open, 30 s at most a press. Nothing
  reaches the car until you press **Let 230i flash the lights** and then **Confirm**. See [Exterior lights](#exterior-lights).

Everything except the ambient light, the exhaust flap and the outside lights only reads the car.

| Home | Drive |
|---|---|
| ![Home](screenshots/home.png) | ![Drive](screenshots/drive-later.png) |
| ![Lights](screenshots/lights.png) | ![Car](screenshots/car.png) |
| ![Exhaust](screenshots/exhaust.png) | ![Exhaust, armed](screenshots/exhaust-armed.png) |
| ![Exterior](screenshots/exterior.png) | ![Modes](screenshots/modes.png) |
| ![Trips](screenshots/trips.png) | |

## Exhaust flap

The flap belongs to the engine computer (DME, diagnostic address `0x12`). The page uses Engine Config's own flap code
from [idrive7-apps](https://github.com/cauliflowermossgrape/idrive7-apps) (`apps/live_adjustments`), unchanged:
BMW's job `2F 60FD 03 03E8` open, `2F 60FD 03 2328` closed, `2F 60FD 00` back to the car. With **Exhaust flap:
tuning software** set to MHD, it uses MHD's own flap setting instead (`2F 02 00 / 01 / 02`).

- **Ships Disarmed:** while Disarmed nothing is sent and no diagnostic link to the engine is opened. The page arms it
  with a second press; **Give the flap back and switch off** sends the hand-back first, then disarms.
- **Close hands back above 4,000 rpm** (2,500 to 5,500 or Never, in Settings), and whenever there is no live engine
  speed, so the engine can open the flap when it needs to.
- **Hold:** the engine lets a tester's command go after about 20 s, so Open and Close are sent again every 15 s
  (or 5 s, or off).
- **Stop all** (the kit's) hands the flap back and holds every other command until it ends.
- Engine Config tested the command on a G20 320i (B48) and one other MG1 car. It has not been run on a G42 230i yet.

- **What the page shows:** the flap's state read back from the engine unit when it gives one. A G42's engine unit
  accepts the command but doesn't report the flap's position, so the page then shows the mode it accepted, with
  "Accepted by the engine unit".

An open flap is louder; noise rules differ by place.

## Exterior lights

The lamp control is Ambient config's (the Sequencer of [idrive7-apps](https://github.com/cauliflowermossgrape/idrive7-apps)
`apps/ambient_config`, from Exterior Lights by Paget96), its files unchanged: `lamps.js`, `strobe.js`, `presets.js`.
230i uses only the sequence: no high beam strobe, light show, flasher lever or Stealth. The page is 230i's own
(`mc_extview.js`, its grid adapted from Ambient config's `seqview.js`), made for the G42 and not the 3 Series:

- **Your car's lights:** before the check, the grid has the lights every G42 has (high beam, cornering left / right,
  turn left / right, parking left / right, brake, reverse; no fog lights). **Check my lights** (two presses, parked,
  with the same checks as a sequence before every flash) flashes each of the 11 light functions once, 150 ms, 0.7 s
  apart, with its name on the screen, and keeps the ones the body controller takes. From then on the grid shows only
  those, and no other light is ever sent, even one in a saved sequence.
- **The picture:** a G42 coupe from above: the light ring, high beam, cornering light and turn signal in each
  headlight, the L-shaped tail lights with the reversing light in them. **Exterior page picture: rear turn signals**
  (Settings): US, the turn signal in the red tail light (the default), or rest of world, amber.
- **How it lights them:** the body controller's own light functions (`LEUCHTEN_FUNKTION`, body controller `0x40`):
  `22 D542` finds them (a read), `2E D542 00 <light> <time>` lights one. The body controller switches each off by itself
  after its time (600 ms at most), so nothing runs brighter than the car makes it and nothing stays on if the app
  stops. At the end every light used is sent with time 0 and the session is left (`10 01`).
- **Off by default:** until **Let 230i flash the lights** and **Confirm**, no diagnostic link is opened, not even a
  read. **Switch off** stops a sequence or the check and sends nothing more.
- **Parked only:** a sequence or the check runs only while the car is in P and standing still, read live from the car
  (the gear's own Park and the raw road speed 0, as the Home page's photo album reads them; a reading older than 1.5 s
  counts as none), someone is in the car, this page is on the screen and Stop all is off. Each is checked again before
  every flash, and the car asked 4 times a second: out of P, rolling, another page or locking up stops it.
- **In unison:** the head unit's link takes one request at a time (about 200 ms each), so a beat's lights can't be
  switched on at the same moment. Each is lit longer by the time the requests after it take (measured as it plays),
  so every light of a beat is lit together for the last 150 ms and goes dark at the same moment.
- **Stalk start** (off until **Stalk start** is switched on on the page; Ambient config's `lever.js`, unchanged):
  flash the high beams quickly 3 times (or twice, in Settings) while parked and the sequence picked last plays, even
  with another page on the screen; hold the flasher 2 s to stop it. It only reads the car's flasher status
  (`statusLightStatus`, 10 times a second while it's on): the stalk, its high beam and its turn signals work as
  always, and pulls while driving start nothing. Every other check above still holds.
- **Limits (Ambient config's):** 30 s at most a press, then a rest at least as long, and at most 2 minutes in any 10.
  The ambient light's own writes wait meanwhile.
- **The body controller:** this 230i's logs show body module `0F2680` (BDC_G05), one that Ambient config's light
  functions are made for. It has not been run on a G42 yet. A BCP_SP21 body controller only flashes the high beam, and
  the page says so.

Flashing lights are only for use on private property; on a public road they are against the rules.

## Health and the log (Settings)

On iDrive 8 these are on the right of 230i's own Settings page (see The Pit Wall look); elsewhere at the bottom of the kit's Settings.


- **Health:** the head unit's processor (all cores, over the last few seconds) and free memory, 230i's own processor
  share and memory, all apps' memory together, and the last few warnings and errors in plain words with how long ago.
  BMW's usual harmless start-up messages are counted, not listed. It reads every 2 s while open (`mc_health.js`).
- **QR log: short:** errors and key events only (the start, the flap, the lights, the Exterior page, the last three
  processor lines); a line that comes again once, with how often. About 1 or 2 pages where the full log takes 8.
  The same codes as the full log: the same header and compression, decoded the same way (`mc_shortlog.js`).
- **Trip summary:** each drive in a card: when, how long, the distance and top speed (the Trips page's drive log),
  the share of time in each driving mode, and how often the exhaust flap opened and how long it stayed open. Nothing
  is polled: the app notes the car's state, the driving mode and the flap as it already hears them, and writes one
  small file when the drive ends (`trip_summary.json`, the newest 20; a drive under a minute is not kept;
  `mc_trips.js`).
- **QR log:** the kit's full log, as before, on the kit's own screen.


Once a minute the log gets a line with the head unit's processor and memory use, for example
`cpu 23% (4 cores, load 1.42) app 2.6% rss 64MB, mem free 812 of 3900MB, apps 9 612MB`:
the whole processor's busy share since the line before, the 1-minute load, this app's own processor share (of one
core) and memory, the memory the system can still give, and the apps the platform counts with their memory together
(it stops apps at 1000 MB). It only reads `/proc` (`apps/m230i_cabin/mc_stats.js`).

## Install over the air (MGU Store)

This repository is an MGU Store repo tree: `mgu-repo.json` at the root, the app in `apps/m230i_cabin`, and the
head unit builds it from source.

1. On the head unit, open the **MGU Store**, then **Sources → Add source**.
2. Type `bobit457/230i` and choose **Branch** (`main`).
3. Open **230i** in the list and tap **Install**. The head unit builds it (a few minutes).
   iDrive 8 installs take effect at the next head-unit restart.
4. Later commits to `main` show up in the Store as updates.

The Store reads this repository without an account once it is public. While it is private, add a GitHub
account in the Store's Settings → Accounts.

## Install from a USB stick

1. Unzip `usb/230i-USB.zip`. You get a folder called `mgu-repo`.
2. Copy `mgu-repo` to the top of a FAT32 or exFAT stick, so the stick has `mgu-repo/230i/mgu-repo.json`.
3. Parked, with the engine running or on a charger, plug the stick into a USB data port.
4. Open the **MGU Store**, find **230i** under the stick source and tap **Install**.

## Change the background

```sh
python3 -I tools/make-wallpaper.py <photo.jpg> /tmp/wallpaper.png
python3 -I tools/make-wallpaper-data.py /tmp/wallpaper.png apps/m230i_cabin/wallpaper_data.js
```

The source image is `assets/m-logo-background.jpeg`; `assets/wallpaper-preview.png` shows the crop.

## Change the Home tile pictures

Put square pictures named `lights`, `drive`, `modes`, `car`, `trips` and `exhaust` (`.jpg`, `.jpeg` or `.png`) in a folder, then:

```sh
python3 -I tools/make-home-tiles.py <folder>            # all six
python3 -I tools/make-home-tiles.py <folder> exhaust    # only the ones named
```

It keeps the middle 90 % of each picture and writes `apps/m230i_cabin/home-tile-<name>.pics` (448 × 448, corners
rounded) and the 1024 px source in `assets/home-tiles/`. The app reads a tile's file only when the screen needs it.
A tile without its file shows the drawn icon instead.

## App photo

`apps/m230i_cabin/icon.png` (140 × 140, under 128 KiB) is the app's photo in the MGU Store list and its icon
in the car's app list. Since 1.1.16 it is the Home Car tile's picture with **230i** in place of its word CAR, in the
same cream and gold lettering (`tools/make-app-icon.py`, from `assets/home-tiles/car.jpg`; the 1024 px version is
`assets/app-icon/icon-230i.png`).

## Frame cost

- The app's own JavaScript takes under 0.06 ms a frame on every page, against 16.7 ms for 60 fps
  (`tests/gpu-report.txt`); the Exterior page's grid about 0.1 ms, measured in the test stand-ins.
- Only the Drive page redraws every frame (30 a second while the car moves: **Drive page while driving** in Settings,
  60 fps to keep every frame), and Exterior 10 times a second (its preview steps a beat). A page with nothing new is
  looked at again 20 times a second, not at every display frame. Home, Lights,
  Modes, Car and Trips redraw when something changes or you tap. The background image is drawn only while Home is on screen.
- In the kit's emulator (software rasteriser on a CPU), 360 Drive frames at 60 fps took 15.7 ms a frame on
  average. On the car the GPU renderer does that drawing.

## The kit

`kit/` is idrive7-apps' kit (MIT), unchanged but for three small changes of 230i's own, each marked `(230i`:
`kit/runtime/display.js` leaves the header out for a page that asks for none (iDrive 8 only; Home does) and has
`openSettings()`, and `kit/runtime/mgu.js` hands that to the app as `ctx.openSettings()` and (1.1.11) takes an
`INVALID_UUID` quietly when the HMI opens the screen itself (looked at again 0.8 s on, asked twice more if it isn't
showing), and (1.1.12) `kit/runtime/fonts.js` takes an app's own atlas with `provide(name, load)` (the Pit Wall
lettering). The kit's own runtime tests pass with them. `tests/test_static.js` checks that every other kit file is
upstream's and that these three keep every upstream line.

## Tests

```sh
git clone https://github.com/cauliflowermossgrape/idrive7-apps ../idrive7-apps
node tests/test_model.js            # page maths and units
node tests/test_screens.js          # every screen, the light switch and the Exhaust page
node tests/test_exhaust.js          # the exhaust flap (Engine Config's own tests + the wiring)
node tests/test_exterior.js         # the outside lights' sequencer (Ambient config's lamps against a stand-in body controller)
node tests/test_health.js           # Settings > Health and the short QR log
node tests/test_trips.js            # Settings > Trip summary, when a page is drawn, the Exterior log, the quiet INVALID_UUID
node tests/test_static.js ../idrive7-apps   # Node 8 rules, kit unchanged from upstream (but the three marked changes)
node tests/preview_id8.js screenshots       # pictures of the pages as iDrive 8 shows them (the kit's own drawing, in software)
```

## Checked here and still needs the car

Checked: the tests above pass (model 314, screens 78,680, exhaust 81, exterior 25, health 35, trips 37 and static 581 checks), the
kit's own runtime tests pass with its three marked changes, and every page renders with the kit's own drawing (`screenshots/`,
`tests/preview_id8.js`), placed in the iDrive 8 screen (2880 × 960, app area 0,76 2880 × 764).

Still needs the car: the head unit's own build and install, the real GPU drawing, and the outside lights' sequence
on a G42 (Ambient config's light functions are made for the G20 family's body module, the one this car reports).

## Changes

- **1.1.16:** **The app's icon** (the MGU Store photo and the car's app list): the Home Car tile's picture with 230i
  in place of its word CAR, same lettering. Nothing else changed.
- **1.1.15:** **Home's emblem:** Bo's drawing of the car, side on, with its black 230i badge, in place of the blue-to-red square and the 230i / M Edition title, straight on Home's background with no card behind it (`home-emblem.pics`, made
  from `assets/home-emblem/car-230i.png` with `tools/make-home-emblem.py`). The rest of Home is as it was.
- **1.1.14:** **Settings in the Pit Wall look** on iDrive 8 (see above): 230i's own Settings page fills the screen
  beside the side menu, the settings a page at a time with their values on the right, and Health, Trip summary and
  QR log: short open in the same look (square buttons, no black sides, no kit header). The full QR log and Settings
  history stay on the kit's screen. Health shows "--" in place of "NaN MB free" when the memory can't be read.
  `tests/preview_id8.js` draws the Settings pages too.
- **1.1.13:** Bo's own change (pull request #5): the optional live boost and horsepower gauges for the cluster, with
  their **Cluster Performance** row in Settings.
- **1.1.12:** **The Pit Wall look** for every page behind Home (see above): the whole iDrive 8 screen, a side menu in
  place of the kit's tab row, Barlow Semi Condensed lettering, the app's own panels, buttons, choices, rev dial, bars
  and gear, the still parts drawn once into layers. On the Tyre pressure panel the names no longer run into its
  title. Kit change, marked: `fonts.js` takes an app's own atlas (`provide`). Home, its background and Settings as they
  were. 1.1.11's changes are all in.
- **1.1.11:** From Bo's 1.1.10 log. **Ambient light after a wake:** when the head unit comes back on after its sleep,
  the light writes wait 1.5 s (and until the diagnostic link is there, 5 s at most), as the first two writes right after
  a wake got no answer; the light engine already sent them again within a second. **Driving:** the Drive page draws 30
  frames a second while the car moves (Settings: **Drive page while driving**, 60 fps if you prefer), and a page with
  nothing new is looked at 20 times a second instead of 60. The log says which page is on the screen. **Opening:** the
  Exterior sequencer is set up after Home's first frame, and the first frame's time is in the log. **INVALID_UUID:** the
  harmless refusal when the car opens 230i's screen itself is no longer an error (kit change, marked). **Exterior,
  ready for its first car test:** a flash the busy link loses is asked once more instead of ending the sequence; the
  log has each stage (the session, the first 4 beats in full, a summary of every run: beat lengths, request times,
  each light's answers) and why a Play played nothing; Check my lights logs each light's answer. **Trip summary** in
  Settings. The test plan is in `development/exterior-first-test.md`.
- **1.1.10:** The manually enabled, parked-only cluster photo album continues in its own Content slot when leaving the 230i centre screen or switching pages. Eight credited BMW Motorsport photos join the original three. Each rotates every 15 seconds; leaving Park, loss of live data, panic, renderer disconnect or shutdown turns it off. No renderer changes or automatic activation.
- **1.1.9:** Home uses the whole screen: on iDrive 8 the screen is wider than the page, so Home now reaches both
  sides (the M logo picture unchanged, its grey carried to the edges) and the tiles spread across it. No tabs at the
  top of Home (only Settings); the pages a tile opens keep every tab, Home first. A sixth tile, **Exhaust**, with
  Bo's picture, the flap's state and, once the flap is switched on, **Open** and **Car's own** (the same commands and
  limits as the Exhaust page). On iDrive 8 Home has no header bar (it draws up to the head unit's status bar) and a
  Settings button of its own: two marked changes in the kit (see The kit). Exterior is now the second part of Lights
  (Interior | Exterior), not a tab of its own. Settings gets **Health** and **QR log: short**.
- **1.1.8:** a lighter load on the car's diagnostic link. The exhaust flap's hold still sends Open (or Close) again
  every 15 s, since the engine unit lets go after about 20 s, but reads the flap back only after a change of mode and
  then once a minute, not after every repeat. At the app's start the jobs on the link take turns: the ambient light's
  first colour at once, the engine unit looked for 5 s later (then Open after start, if on), the light table read at
  15 s, the body controller for the Exterior page at 25 s. A press on either page doesn't wait. The engine unit is no
  longer looked for again (and the flap sent again) each time another part of the app sets up its own link.
- **1.1.6:** Bo's Double flash as the Exterior page's second sequence: the left parking light and left turn signals
  flash twice, then the right's, round and round. The picture shows the mirror turn signals and the tail lights with
  the parking light. A beat's lights now flash in unison (the earlier ones lit longer, so all go dark together).
  Stalk start: 2 or 3 quick high beam flashes while parked play the sequence picked last; the
  flasher held 2 s stops it.
- **1.1.5:** an Exterior page: a light sequencer for the outside lights, made for the G42 (its lights, its picture,
  Check my lights, your own sequences), on Ambient config's lamp control; off until switched on there, parked only.
- **1.1.4:** the Home tiles show Bo's own pictures (the name is in each picture, the tile's line under it); the
  background is unchanged.
- **1.1.3:** BMW's SDK can't build its vehicle data on this head unit (it isn't given to home-made apps), so the car's
  units failed at the start with an unhandled rejection, and pwfStatus at shutdown. The app now catches both and writes
  one line instead; it keeps its own Units setting. Adding the units field in 1.1.1 only moved the error.
- **1.1.1:** the processor and memory line in the log; the Exhaust page shows an accepted command as the flap's
  state when the car gives no read-back; the car's units field is declared again, so BMW's SDK no longer fails at
  the start ("CurrentVehicleUnits ... 'getValue' of undefined", then an unhandled rejection).
- **1.1.0:** the Exhaust page.

## Credits

Built on the MGU App Kit and Ambient config's light engine from
[idrive7-apps](https://github.com/cauliflowermossgrape/idrive7-apps) (MIT), unchanged. See `NOTICE` and `LICENSE`.

Not made by or affiliated with BMW. BMW, M and the M logo are trademarks of BMW AG.

### Cluster photo album image credits

The eight additional Motorsport photos are individually credited and licensed in [NOTICE](NOTICE), also included with the app. Their Creative Commons licenses apply to the adapted image assets separately from the app software license.
