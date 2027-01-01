'use strict';
// Layout sketches: each page's draws from the test harness, written as JSON for tests/sketch.py to paint. A sketch, not
// a screenshot: the kit's own panels, buttons and fonts look finer on the car.
//   node tests/sketch.js <out dir>
const fs = require('fs');
const path = require('path');
const H = require('./harness');
const out = process.argv[2];
const drives = [{ at: Date.now() - 600000, live: true, s: { km: 21.7, moving: 1490, vAvg: 56, vMax: 118, gFwd: 0.46, gBrake: 0.78, gSide: 0.81, warm: 380 } },
    { at: Date.now() - 90000000, s: { km: 8.4, moving: 820, vAvg: 41, vMax: 96 } }, { at: Date.now() - 180000000, s: { km: 33.9, moving: 2210, vAvg: 61, vMax: 127 } }];
const look = { kind: 'solid', upper: { rgb: [30, 170, 255], bright: 85 }, lower: { rgb: [255, 0, 24], bright: 85 }, speed: 2 };
const shots = [
    ['1-light-off', {}, 0],
    ['2-light-on', { settings: { lightsOwner: true, on: true, look }, lightState: 'ours' }, 0],
    ['3-modes', { settings: { lightsOwner: true, on: true, look, mode_sport: { kind: 'solid', upper: { rgb: [255, 0, 24], bright: 85 }, lower: { rgb: [255, 0, 24], bright: 85 }, speed: 2 }, mode_eco: 'original' } }, 1],
    ['4-drive', { car: { rpm: 3650, speed: 88, oil: 66, coolant: 88, gLong: 0.21, gLat: -0.34, gear: 4, stage: 'D' } }, 2],
    ['5-car', {}, 3],
    ['6-trips', { drives }, 4],
];
(async () => {
    for (const s of shots) {
        const h = H.load(Object.assign({ sketch: true }, s[1]));
        await h.started; await h.settle(5);
        if (s[2]) await h.tab(s[2]);
        if (s[2] === 3) {
            h.handlers['de.bmw.infotainment.vehicle.TPMS'].statusTyrePressure({ actualValuePressureTyreFLH: 236, actualValuePressureTyreFRH: 238, actualValuePressureTyreRLH: 212, actualValuePressureTyreRRH: 240 });
            h.handlers['de.bmw.infotainment.vehicle.TPMS'].statusTargetTyrePressure({ targetPressureTyreFLH: 240, targetPressureTyreFRH: 240, targetPressureTyreRLH: 240, targetPressureTyreRRH: 240 });
            h.handlers['de.bmw.infotainment.KombiIF'].statusRangeTankStatus({ mileageKilometre: 12000, range: 412, fluidLevelFuelTank: 63 });
            h.handlers['de.bmw.infotainment.vehicle.CDS'].statusBattery2({ conditionBatteryChargingCondition: 86 });
            h.handlers['de.bmw.infrastructure.EnvironmentalInformation'].ExteriorTemperature({ temperatureExterior: 133 });
            await h.settle(520);
        }
        await h.frame();
        fs.writeFileSync(path.join(out, s[0] + '.json'), JSON.stringify(h.drawn));
    }
    process.exit(0);
})();
