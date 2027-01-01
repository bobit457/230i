# 230i 1.1.2 — parked album activation candidate

The 1.1.0 on-car logs show the requested statusGearboxDrive getter is not
available on the tested firmware; the existing VehicleInformation
subscription does report an explicit P via DataPowerTrain2. The app
formerly attempted the unsupported getter unconditionally.

The candidate requests read + subscription for DataPowerTrain2; the kit
installer removes a missing access flag while retaining supported flags.
The app checks the generated interface config before calling a getter.
It reuses the existing Car watch handlers for fresh raw notifications,
without adding a second vehicle subscription. Numeric selector mappings
are distinct: DataPowerTrain2 P=3, statusGearboxDrive P=1. Neither the
combined N/P value nor learned gear 0 is P. Both selector and raw zero
speed must be independently fresh; unavailable, invalid, stale, moving,
hidden, demo or lost provider means off. Nothing auto-enables. The screen
now distinguishes unavailable Park/speed data from renderer startup or
registration failures; renderer readiness must be acknowledged.

Off-car regression against the upstream App Kit Car implementation and
mock interface configuration/proxies passed 13 scenarios, including the
actual P notifier format, missing getter, numeric P, active getter,
staleness, N, movement, unknown, provider loss and leaving Park.
Original album byte-exact rotation and withdrawal test also passed.
No shared renderer, target registration, vehicle writes, photo assets
or unrelated UI code were changed (except the Car constructor adapter).

This does **not** verify that the alternate getter exists on this BMW,
that notifier updates are sufficiently frequent while parked, or that
the physical cluster registers the target. For a stationary-only
hardware test, install this candidate from its branch, confirm P while
parked, open Home and enable the album. Select the dedicated widget only
if it appears. If it remains off, collect the newest QR log page after
the attempt. Do not restart the shared renderer while driving or bypass
the safety checks. Do not merge to main until stationary hardware checks
pass, including normal warnings and stock layouts.
