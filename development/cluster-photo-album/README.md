# 230i ID8 parked photo album — development branch
The original three BMW photos supplied for this repository are preserved.
Eight additional licensed Motorsport photos have been prepared for this local
candidate, resized proportionally into metadata-free 540x380 RGBA and compressed
as .pics. See the root and packaged app NOTICE for exact authors, sources and
licenses. Rotation stays at 15 seconds per photo, 165 seconds per eleven-photo loop.
Original uploads and private Neon Cabin album are not included.

The Store repo-tree manifest retains the existing 230i app build and adds
the ID8-only m230i-photo-widget registration tool. It installs exclusively
the two root-owned registration files; no service, executable, hooks,
renderer patch, restart, or vehicle write. The 230i app candidate is
v1.0.1, ID8 only, requiring this tool and Cluster Renderer 0.11.13.
Published baseline: Cluster Renderer 0.11.13, MGU Deploy 0.8.62,
Updater 0.8.103, Store 0.9.67 (catalogs inspected 2027-01-01 UTC).
The target m230iphoto, content 43204978, and scene 0x4d4755004978 are
separate from the old Neon Cabin candidate and OEM content. Actual uniqueness
on the car must be verified. Only one album/app should be installed/tested.

Home contains a Cluster Photo Album on/off control, off at startup. A manually
confirmed activation uses independently fresh explicit P selector and zero
raw speed from M Cabin's existing read-only signal proxies; no demo or
guessed gear. Rejected getter, unavailability, stale or unknown state,
moving, leaving P, app panic, vehicle away/switching off, head-unit user-off,
MainApp shutdown or renderer loss stops and drops its own image. No automatic
reactivation or widget focus. The driver selects 230i Photo Album in the
cluster's own widget menu while parked.

The separate, unpublished background-persistence candidate keeps the album
controller in the existing in-process background session, sharing the Car
instance with the UI. It requires a confirmed, visible Home-page activation;
switching centre-screen tabs, hiding the app or an iDrive popup does not turn
it off. Strict fresh raw P and zero-speed checks still run when hidden. The
album never enables itself at autostart, wake or after process termination.
Normal process shutdown and renderer loss end the session; do not attempt to
keep the app alive against BMW's resource limits. No change to registration,
renderer binary, photo assets or exterior sequencer. The candidate is not
released or installed: actual iDrive app-switch and shutdown behavior still
needs parked in-car verification.

## Verification and remaining work
Node syntax, simulated control tests, real upstream client protocol rotation
with synthetic stationary state, and native ID8 renderer host configuration/
compositor checks are local tests only. The actual BMW SDK build, physical
cluster warning coexistence, raw Park getter availability/freshness, runtime
installation and sleep/wake are not yet verified on this G42. No production
OTA merge until test/verification with the car parked; do not use on road.
Never restart shared Cluster Renderer while an ID8 car is running.
Existing Home wallpaper, icon, pages and ambient behavior were preserved.

See CONTROL-TEST-RESULTS.txt, ALBUM-TEST-RESULTS.txt, and
NATIVE-REGISTRATION-TEST.txt for test status. The candidate tool config uses
the existing supported per-tool drop-in mechanism, documented in
https://github.com/robertnisipeanu/idrive-apps/blob/main/native/cluster-render/README.md
and the repo-tree tool packaging at
https://github.com/robertnisipeanu/mgu-store/blob/main/docs/PUBLISHING.md .
