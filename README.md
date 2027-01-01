# 230i: one iDrive 8 app for the BMW 230i (MGU Store)

One app for the iDrive head unit, installed through the [MGU Store](https://github.com/robertnisipeanu/mgu-store),
in a Neon / night look: deep black, blue-to-red edges and lit digits. The Home screen has the BMW M logo as its
background and tiles that open each page.

Head unit only. Nothing here draws on the instrument cluster or touches a safety system.

![Home on the iDrive 8 screen](screenshots/idrive8-home.png)

## Pages

- **Home**: the M logo background, the 230i title and a picture tile for each page (the tab bar still works too).
- **Lights**: ambient light in any colour, upper and lower lights, brightness, effects (solid, breathe,
  rainbow, fade, wave) and an M split. Nothing reaches the lights until you press
  **Let 230i change the lights** and then **Confirm**.
- **Modes**: a light colour for each driving mode (Sport, Comfort, Eco Pro, Adaptive).
- **Drive**: revs, speed, gear, oil and coolant, a warm-up rev guide and g forward and sideways, at 60 fps.
- **Car**: range, fuel, tyre pressures against the car's targets, 12 V battery, outside temperature.
- **Trips**: each drive's distance, time, average and top speed, peak g and warm-up time.

- **Exhaust**: the exhaust flap Open, Closed, back to the car's own control, or following the driving mode
  (Sport open, Comfort and Adaptive the car's own, Eco Pro closed). Nothing reaches the car until you press
  **Let 230i move the exhaust flap** and then **Confirm**. See [Exhaust flap](#exhaust-flap).

Everything except the ambient light and the exhaust flap only reads the car.

| Home | Drive |
|---|---|
| ![Home](screenshots/home.png) | ![Drive](screenshots/drive-later.png) |
| ![Lights](screenshots/lights.png) | ![Car](screenshots/car.png) |
| ![Exhaust](screenshots/exhaust.png) | ![Exhaust, armed](screenshots/exhaust-armed.png) |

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

## Log (Settings > QR log)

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

Put five square pictures named `lights`, `drive`, `modes`, `car` and `trips` (`.jpg`, `.jpeg` or `.png`) in a folder, then:

```sh
python3 -I tools/make-home-tiles.py <folder>
```

It keeps the middle 90 % of each picture and writes `apps/m230i_cabin/home-tile-<name>.pics` (448 × 448, corners
rounded) and the 1024 px source in `assets/home-tiles/`. The app reads a tile's file only when the screen needs it.
A tile without its file shows the drawn icon instead.

## App photo

`apps/m230i_cabin/icon.png` (140 × 140, under 128 KiB) is the app's photo in the MGU Store list and its icon
in the car's app list.

## Frame cost

- The app's own JavaScript takes under 0.06 ms a frame on every page, against 16.7 ms for 60 fps
  (`tests/gpu-report.txt`).
- Only the Drive page redraws every frame. Home, Lights, Modes, Car and Trips redraw when something changes
  or you tap. The background image is drawn only while Home is on screen.
- In the kit's emulator (software rasteriser on a CPU), 360 Drive frames at 60 fps took 15.7 ms a frame on
  average. On the car the GPU renderer does that drawing.

## Tests

```sh
git clone https://github.com/cauliflowermossgrape/idrive7-apps ../idrive7-apps
node tests/test_model.js            # page maths and units
node tests/test_screens.js          # every screen, the light switch and the Exhaust page
node tests/test_exhaust.js          # the exhaust flap (Engine Config's own tests + the wiring)
node tests/test_static.js ../idrive7-apps   # Node 8 rules, kit unchanged from upstream
```

## Checked here and still needs the car

Checked: the tests above pass (309, 3,873, 431 and 74 checks), and every page renders in the kit's own emulator
(`screenshots/`), placed in the iDrive 8 screen (2880 × 960, app area 0,76 2880 × 764).

Still needs the car: the head unit's own build and install, the real GPU drawing, and the ambient light
engine on a G42 (it is car-tested on the G20 family, which uses the same body module).

## Changes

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
