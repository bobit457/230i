# 230i: one iDrive 8 app for the BMW 230i (MGU Store)

One app for the iDrive head unit, installed through the [MGU Store](https://github.com/robertnisipeanu/mgu-store),
in a Neon / night look: deep black, blue-to-red edges and lit digits. The Home screen has the BMW M logo as its
background and tiles that open each page.

Head unit only. Nothing here draws on the instrument cluster or touches a safety system.

![Home on the iDrive 8 screen](screenshots/idrive8-home.png)

## Pages

- **Home**: the M logo background, the 230i title and a tile for each page (the tab bar still works too).
- **Lights**: ambient light in any colour, upper and lower lights, brightness, effects (solid, breathe,
  rainbow, fade, wave) and an M split. Nothing reaches the lights until you press
  **Let 230i change the lights** and then **Confirm**.
- **Modes**: a light colour for each driving mode (Sport, Comfort, Eco Pro, Adaptive).
- **Drive**: revs, speed, gear, oil and coolant, a warm-up rev guide and g forward and sideways, at 60 fps.
- **Car**: range, fuel, tyre pressures against the car's targets, 12 V battery, outside temperature.
- **Trips**: each drive's distance, time, average and top speed, peak g and warm-up time.

Everything except the ambient light only reads the car.

| Home | Drive |
|---|---|
| ![Home](screenshots/home.png) | ![Drive](screenshots/drive-later.png) |
| ![Lights](screenshots/lights.png) | ![Car](screenshots/car.png) |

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
node tests/test_screens.js          # every screen and the light switch
node tests/test_static.js ../idrive7-apps   # Node 8 rules, kit unchanged from upstream
```

## Checked here and still needs the car

Checked: the tests above pass (292, 3,522 and 340 checks), and every page renders in the kit's own emulator
(`screenshots/`), placed in the iDrive 8 screen (2880 × 960, app area 0,76 2880 × 764).

Still needs the car: the head unit's own build and install, the real GPU drawing, and the ambient light
engine on a G42 (it is car-tested on the G20 family, which uses the same body module).

## Credits

Built on the MGU App Kit and Ambient config's light engine from
[idrive7-apps](https://github.com/cauliflowermossgrape/idrive7-apps) (MIT), unchanged. See `NOTICE` and `LICENSE`.

Not made by or affiliated with BMW. BMW, M and the M logo are trademarks of BMW AG.
