# 230i Performance — Pit Wall ID8 widget candidate

Development candidate 1.1.13 based on main 1.1.12 / 930b107e09d309458f83ecf375391a2558238a6e.
The gauge is isolated to its own Content target and Settings row. Existing Pit Wall layout, trip summary and photo album are retained.

## Driver-facing behavior

Settings → Cluster Performance → Enable while parked. The control requires
fresh, real raw zero speed and P (getter where present, latest notification
otherwise). Manually choose 230i Performance in the cluster's factory
Content menu. The live engine readouts are in an independent content slot,
not a full-cluster takeover. After activation the background service continues
reading telemetry when the centre-screen app is hidden and as the vehicle
leaves Park or travels at speed; neither is an ongoing stop condition. Turn
off from the settings card. No stock
warning/ADAS/map/HUD override, no auto focus, no remembered widget selection,
no forced renderer service restart, no retry after disconnect, no automatic
activation after power cycles, no slideshow behavior changes. No vehicle
commands or extra diagnostic queries. The native renderer registration
is a separate tool and uses the same supported drop-in format as the photo
album, with independent scene and content IDs. Its preview shows dashes,
never simulated readings. Validate real vehicle behavior while parked
before approving a device build or any driving use.

The two minimal OEM-inspired horizontal gauges are Boost (PSI, 0–25 scale) and
Power (HP, 0–400 scale); no app name, title, header, card border or caption. The
transparent RGBA background leaves the factory cluster/drive-mode gradient visible; no solid backing or captured background texture. The sample frame is 85% fully transparent, including corners and inter-gauge gap. The number is prefixed
with a tilde only when horsepower is estimated. Larger legitimate values are displayed numerically
with a capped scale. Unknown or stale values are dashes. There is no flashing or animation. One RGBA layer in the
same 540x380 independent center room as the previously verified photo widget.
Only the changed dial rectangles are sent, at most 2 refreshes/second
plus immediate shown/hidden transitions; no continuous traffic while the
widget is hidden. This app does not reserve bandwidth from other apps.

## Data sources

Uses the app's existing background SOME/IP FES, CDS and Vehicle
subscriptions, augmented with read-only sport-display fields:
- FES statusSwitchDriveDynamicSport2.displayBoostPressure; actual pressure
  unit from Vehicle.statusNewCurrentUnitsStatusExt.unitOfMeasurementAirPressure.
  Scaling from upstream M Vitals: 0.01 bar / 1 kPa per raw bit for BAR/KPA,
  0.1 psi per bit for PSI. It remains unverified on this exact G42/firmware;
  unknown units, sentinel/invalid values, unchanging placeholders, provider
  loss or data beyond 3 seconds show dashes. Compare to known stock sport
  display or authorized passive logs before relying on scale.
- FES displaySportPowertrain.displaySportPowerPowertrain native signed
  display kW around 2047, converted to mechanical HP. If unavailable,
  estimate from fresh, independently time-stamped crank torque and rpm:
  kW = Nm × rpm / 9549; HP = kW × 1.34102. Mark the fallback with a tilde on the numeric display.
  Not a dyno/at-wheel measurement, not a tuned engine rating.
- No UDS/OBD, DME polling, service requests or actuator commands are added,
  and no synthetic demo readings in the car. If factory signals aren't
  exposed, the gauges do not pretend to work.

Reference: cauliflowermossgrape/idrive7-apps M Vitals,
commit 0a5f8bb27199cd17b13198de098e7e539512096f,
apps/car_vitals/app.json and main.js (MIT):
https://github.com/cauliflowermossgrape/idrive7-apps/tree/0a5f8bb27199cd17b13198de098e7e539512096f/apps/car_vitals

## Verification

Host tests (not connected to any BMW):
- node development/cluster-performance/test.js with CLUSTER_CLIENT pointing
  to upstream cluster_render_client.js: source conversion, stale/unknown,
  exact RGBA partial update protocol, other targets refused, standby
  selection, shutdown, manual activation and panic.
- Native host C++ configuration parser: both album/performance drop-ins
  loaded together; clean distinct content/scene IDs, focus disabled.
  Preview is a regular PNG under 1 MB.
- Background integration using the actual mc_bg.js lifecycle and control: simulated
  Park-to-Drive, speed changes and center-screen visibility/focus changes while
  native telemetry continues; album remains Park-only. Power-off and panic stop
  the gauge, and no automatic restart occurs.
- Existing app screens, model, health, exhaust, exterior, photo-rotation,
  Park and background diagnostics retained and passed.
- Node host runtime and source tests, not a physical HMI install.
