'use strict';
// GPU / frame-cost probe for the all-in-one app: per-page app-JS frame time, draw-call
// count, and which pages are in the 60 fps animation path (the GPU's real load).
// Runs against the same stand-ins as test_screens (no real car / GPU here).
const H = require('./harness');
const P = { home: 0, light: 1, modes: 2, drive: 3, car: 4, trips: 5 };

function timeRenders(h, n) {
    const i0 = h.calls.images, t0 = process.hrtime();
    for (let k = 0; k < n; k++) { h.settings.set('_probe', k); /* forces dirty */ const r = h.loops[0](); if (r && r.then) { /* sync path in harness */ } }
    const dt = process.hrtime(t0);
    return { ms: (dt[0] * 1e3 + dt[1] / 1e6) / n, rendered: h.calls.images - i0 };
}

(async () => {
    // a busy car + drives so every page has something to draw
    const car = { rpm: 4100, speed: 96.5, oil: 62, coolant: 86, gLong: 0.31, gLat: -0.22, gear: 3, stage: 'D' };
    const drives = [{ at: Date.now() - 6e5, s: { km: 12.3, moving: 1234, vAvg: 52, vMax: 131, gFwd: 0.42, gBrake: 0.81, gSide: 0.93, warm: 410 } }];

    const pages = [
        ['Home', P.home, { car, drives }],
        ['Light (solid)', P.light, { car, drives, settings: { lightsOwner: true, on: true } }],
        ['Light (wave effect)', P.light, { car, drives, settings: { lightsOwner: true, on: true, look: { kind: 'wave', upper: { rgb: [30, 170, 255], bright: 60 }, lower: { rgb: [255, 0, 24], bright: 60 }, speed: 3 } } }],
        ['Modes', P.modes, { car, drives, settings: { lightsOwner: true, on: true } }],
        ['Drive', P.drive, { car, drives }],
        ['Car', P.car, { car, drives }],
        ['Trips', P.trips, { car, drives }],
    ];

    console.log('page                 | app JS ms/frame | draw calls | 60fps path');
    console.log('---------------------|-----------------|------------|-----------');
    for (const [name, idx, opts] of pages) {
        const h = H.load(opts);
        await h.started; await h.settle(5);
        await h.tab(idx); await h.frame();
        const ops = h.last.ops;
        const r = timeRenders(h, 600);
        // is this page in the always-render (60 fps) path? only Drive renders every tick with no change
        const h2 = H.load(opts); await h2.started; await h2.settle(5); await h2.tab(idx); await h2.frame();
        const before = h2.calls.images; for (let i = 0; i < 60; i++) await h2.loops[0]();
        const perFrame = h2.calls.images - before;               // renders in 60 idle ticks (no input, no change)
        const path = perFrame >= 60 ? 'yes (every frame)' : perFrame === 0 ? 'no (still)' : 'partial (' + perFrame + '/60)';
        console.log(name.padEnd(20) + ' | ' + r.ms.toFixed(4).padStart(15) + ' | ' + String(ops).padStart(10) + ' | ' + path);
    }

    // The wallpaper specifically: confirm it is NOT blitted every frame (Home is a still page).
    const h = H.load({ car }); await h.started; await h.tab(P.home); await h.frame();
    const n = h.calls.images; for (let i = 0; i < 120; i++) await h.loops[0]();
    console.log('\nHome wallpaper: ' + (h.calls.images - n) + ' redraws over 120 idle ticks (0 = drawn only when shown/touched, so no per-frame image blit)');
})();
