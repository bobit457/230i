'use strict';
const path = require('path');
const fs = require('fs');
// 230i's screens and its light switch, run against stand-ins (tests/harness.js): nothing reaches the lights until
// the driver confirms; each page draws in each state, inside the screen, with glyphs the fonts have; a frame's own
// JavaScript stays far under the 16.7 ms a 60 fps frame has.
//   node tests/test_screens.js
const H = require('./harness');

let fails = 0, checks = 0;
const ok = (c, msg) => { checks++; if (!c) { fails++; console.log('FAIL ' + msg); } };

/* Every text of the last frame: inside the 1600 x 520 screen, inside the panel it starts in, every glyph in its font. */
function layoutOk(h, what) {
    const f = h.last;
    ok(!!f, what + ': a frame was drawn');
    if (!f) return;
    f.texts.forEach((t) => {
        if (!t.s.trim()) return;
        ok(t.x >= 0 && t.x + t.w <= 1600 && t.y - t.size * 0.8 >= 0 && t.y <= 520, what + ': "' + t.s + '" inside the screen (' + Math.round(t.x) + '..' + Math.round(t.x + t.w) + ', y ' + Math.round(t.y) + ')');
        const p = f.panels.filter((q) => t.x >= q.x - 1 && t.x < q.x + q.w && t.y > q.y && t.y <= q.y + q.h + 8)[0];
        if (p) ok(t.x + t.w <= p.x + p.w + 1, what + ': "' + t.s + '" fits its panel "' + p.title + '" (' + Math.round(t.x + t.w) + ' > ' + (p.x + p.w) + ')');
        const miss = H.missing(t.s, t.size, t.font);
        ok(!miss.length, what + ': "' + t.s + '" has every glyph in ' + t.font + ' ' + t.size + ' (missing ' + miss.join('') + ')');
    });
    // buttons' labels fit their boxes
    f.buttons.forEach((b) => {
        const size = b.seg ? Math.min(20, Math.max(17, b.h * 0.46)) : b.h * 0.42;
        // (a segment's label as the kit draws it: bold, spaced 0.3, 8 px clear each side; a button's as before)
        const lw = b.seg ? H.measure(b.label, size, 'bold') + 0.3 * Math.max(0, b.label.length - 1) : H.measure(b.label, size, 'label');
        ok(lw <= b.w - (b.seg ? 16 : 12), what + ': the label "' + b.label + '" fits its button (' + Math.round(lw) + ' in ' + Math.round(b.w) + ')');
        ok(b.x >= 0 && b.x + b.w <= 1600 && b.y >= 44 && b.y + b.h <= 520, what + ': the button "' + b.label + '" is on the page');
    });
    // nothing to press overlaps something else to press
    const ts = f.targets;
    for (let i = 0; i < ts.length; i++) {
        for (let j = i + 1; j < ts.length; j++) {
            const a = ts[i], b = ts[j];
            const over = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
            ok(!over, what + ': "' + a.key + '" and "' + b.key + '" do not overlap');
        }
    }
}
// (case aside: the Pit Wall look writes its titles, labels and buttons in capitals)
const hasText = (h, re) => { const r = new RegExp(re.source, re.flags.indexOf('i') < 0 ? re.flags + 'i' : re.flags); return h.last.texts.some((t) => r.test(t.s)); };
const bigWord = (h) => (h.last.texts.find((t) => t.size === 72) || {}).s;   // the Exhaust page's flap state

(async () => {
    // ===== 1. lights off (the default): nothing talks to the body module =====
    {
        const h = H.load();
        await h.started;
        await h.tab(1);
        await h.frame();
        ok(h.calls.diag === 0 && h.calls.lightsNew === 0, 'off: no diagnostic link and no light engine');
        ok(h.bg.owner() === false && h.values.lightsOwner === false, 'off by default');
        ok(h.bg.ambient.allowed() === false, 'off: BMW\'s colour slots may not be written');
        h.bg.ambient.setSlot(3);
        ok(h.calls.ambientWrites === 0, 'off: a slot write is refused');
        ok(hasText(h, /Nothing is sent to it/), 'off: the status says nothing is sent');
        ok(!!h.find('owner-on') && h.last.buttons.some((b) => b.key === 'owner-on' && b.confirm && b.primary), 'off: the switch-on button asks to confirm');
        ok(!h.last.targets.some((t) => /^sw-/.test(t.key)), 'off: no swatches to press');
        ok(h.touch(1, 300, 290 - 150) === false, 'off: the ring takes no touch');
        layoutOk(h, 'Light (off)');
        // a first press only arms it
        await h.press('owner-on');
        ok(h.calls.diag === 0 && h.values.lightsOwner === false, 'one press: still off');
        await h.frame();
        ok(h.last.buttons.some((b) => b.key === 'owner-on' && b.label === 'Confirm'), 'one press: the button says Confirm');
        // the second press switches it on
        await h.press('owner-on');
        await h.settle(5);
        ok(h.values.lightsOwner === true && h.calls.diag === 1 && h.calls.lightsNew === 1, 'confirmed: the engine starts once');
        ok(h.calls.block[h.calls.block.length - 1] === false, 'confirmed: the lights are not blocked');
        ok(h.calls.find >= 1, 'confirmed: the car\'s lights are looked for');
        ok(h.bg.ambient.allowed() === true, 'on: BMW\'s colour slots may be written');
        await h.frame();
        layoutOk(h, 'Light (on)');
        ok(hasText(h, /Looking for the car/), 'on: looking for the lights');
        // ---- a swatch: the look for all lights, switched on ----
        await h.press('sw-M Red');
        const l1 = h.calls.setLook[h.calls.setLook.length - 1];
        ok(l1 && l1.upper.rgb.join() === '255,0,24' && l1.lower.rgb.join() === '255,0,24' && h.values.on === true, 'M Red on all lights');
        // ---- the upper part only ----
        await h.press('part-upper');
        await h.frame();
        await h.press('sw-M Light Blue');
        const l2 = h.calls.setLook[h.calls.setLook.length - 1];
        ok(l2.upper.rgb.join() === '30,170,255' && l2.lower.rgb.join() === '255,0,24', 'M Light Blue on the upper lights only');
        // ---- effects and speed ----
        await h.press('fx-breathing');
        ok(h.values.look.kind === 'breathing', 'effect: breathe');
        await h.frame();
        ok(!!h.find('sp-3'), 'a moving effect offers its speed');
        await h.press('sp-3');
        ok(h.values.look.speed === 3, 'speed: fast');
        await h.press('fx-solid');
        await h.frame();
        ok(!h.find('sp-3') && hasText(h, /Changes go to the car as you pick them/), 'a still effect: no speed, the live hint');
        // ---- M split ----
        await h.press('m-split');
        ok(h.values.look.upper.rgb.join() === '30,170,255' && h.values.look.lower.rgb.join() === '255,0,24' && h.values.look.kind === 'solid', 'M split');
        // ---- the ring: a drag sends at most one change every 120 ms, and the last one where the finger lets go ----
        await h.press('part-all');
        const before = h.calls.setLook.length;
        ok(h.touch(1, 300, 290 - 158) === true, 'the ring takes a touch');
        for (let i = 0; i < 20; i++) h.touch(2, 300 + i * 4, 290 - 158 + i);
        const during = h.calls.setLook.length - before;
        ok(during === 1, 'a quick drag: one change so far, the rest held back (' + during + ')');
        h.touch(3, 300 + 158, 290);
        const lx = h.calls.setLook[h.calls.setLook.length - 1];
        ok(h.calls.setLook.length - before === 2 && lx.upper.rgb.join() === lx.lower.rgb.join(), 'let go: the last colour goes');
        ok(lx.upper.rgb.join() === '128,255,0' || lx.upper.rgb[1] === 255, 'the colour at 90 degrees is a green-yellow (' + lx.upper.rgb.join() + ')');
        await h.settle(150);
        ok(h.calls.setLook.length - before === 2, 'no late change after letting go');
        // ---- the slider ----
        ok(h.touch(1, 652 + 860, 264) === true, 'the slider takes a touch');
        h.touch(3, 652 + 860, 264);
        ok(h.values.look.upper.bright === 100 && h.values.look.lower.bright === 100, 'brightness 100 on all');
        h.touch(1, 652 - 10, 264); h.touch(3, 652 - 10, 264);
        ok(h.values.look.upper.bright === 5, 'brightness never below 5');
        // ---- the car's own colour ----
        await h.frame();
        await h.press('car-colour');
        ok(h.calls.carColour === 1 && h.values.on === false, 'the car\'s own colour');
        await h.frame();
        ok(!!h.find('look-on'), 'then: turn my colour on');
        await h.press('look-on');
        ok(h.values.on === true, 'my colour back on');
        // ---- Modes ----
        await h.tab(2);
        await h.frame();
        layoutOk(h, 'Modes');
        await h.press('mode-sport-2');
        const ml = h.calls.setModeLook[h.calls.setModeLook.length - 1];
        ok(ml[0] === 'sport' && ml[1].upper.rgb.join() === '255,0,24' && ml[1].kind === 'solid', 'Sport: M Red');
        await h.press('mode-comfort-bmw');
        ok(h.values.mode_comfort === 'original', 'Comfort: BMW\'s');
        await h.press('mode-sport-own');
        ok(h.values.mode_sport === null, 'Sport: my colour');
        await h.press('tog-follow');
        ok(h.values.follow === false, 'by driving mode off');
        await h.frame();
        ok(h.last.buttons.some((b) => b.key === 'tog-follow' && b.label === 'By driving mode: off'), 'the toggle says off');
        // ---- switching off: two presses, then every light back to the car ----
        await h.tab(1);
        await h.frame();
        await h.press('owner-off');
        ok(h.values.lightsOwner === true, 'switch off, one press: still on');
        await h.frame();
        await h.press('owner-off');
        await h.settle(5);
        ok(h.values.lightsOwner === false && h.calls.block[h.calls.block.length - 1] === true, 'switched off: the lights given back (blocked)');
        ok(h.bg.ambient.allowed() === false, 'switched off: no slot writes');
        await h.frame();
        ok(!!h.find('owner-on') && !h.last.targets.some((t) => /^sw-/.test(t.key)), 'switched off: the switch-on button again, no swatches');
        // and on again: the same engine, unblocked, lights looked for again
        const finds = h.calls.find;
        await h.press('owner-on'); await h.press('owner-on'); await h.settle(5);
        ok(h.calls.lightsNew === 1 && h.calls.diag === 1 && h.calls.block[h.calls.block.length - 1] === false && h.calls.find > finds, 'on again: same engine, unblocked, looked for');
        // the car locked and left: the engine hears it
        h.handlers['de.bmw.infrastructure.VehicleCondition'].VehicleCondition({ statusConditionVehicle: 2 });
        ok(h.calls.away === true, 'locked and left: away');
        h.handlers['de.bmw.infrastructure.VehicleCondition'].VehicleCondition({ statusConditionVehicle: 10 });
        ok(h.calls.away === false, 'driving: back');
    }

    // ===== 2. saved as on: the engine starts with the app =====
    {
        const h = H.load({ settings: { lightsOwner: true, on: true, look: { kind: 'wave', upper: { rgb: [0, 70, 255], bright: 60 }, lower: { rgb: [255, 0, 24], bright: 60 }, speed: 2 } }, lightState: 'none' });
        await h.started; await h.settle(5);
        ok(h.calls.diag === 1 && h.calls.lightsNew === 1, 'saved on: the engine starts at the platform start');
        await h.tab(1); await h.frame();
        layoutOk(h, 'Light (lights not answering)');
        ok(!!h.find('look-again') && !h.find('sp-3'), 'lights not answering: look again (in place of the speed)');
        await h.press('look-again');
        ok(h.calls.find >= 2, 'look again: looked for');
    }

    // ===== 3. IterioDev's Comfort writing the same lights =====
    {
        const h = H.load({ settings: { lightsOwner: true, on: true }, comfort: true });
        await h.started; await h.settle(5);
        await h.tab(1); await h.frame();
        ok(h.calls.holds.some((x) => x[0] === 'comfort' && x[1] === true), 'Comfort: our writes held');
        ok(hasText(h, /stands aside/) && !h.last.targets.some((t) => /^sw-|^fx-/.test(t.key)), 'Comfort: says so, nothing to press');
        ok(h.touch(1, 300, 290 - 158) === false, 'Comfort: the ring takes no touch');
        layoutOk(h, 'Light (Comfort)');
    }

    // ===== 4. Drive, Car and Trips: every state draws; the Drive page runs every frame =====
    const cars = [
        {},
        { rpm: 820, speed: 0, oil: 24, coolant: 30, gLong: 0, gLat: 0, gear: 0, stage: 'P' },
        { rpm: 4100, speed: 96.5, oil: 62, coolant: 86, gLong: 0.31, gLat: -0.22, gear: 3, stage: 'D' },
        { rpm: 6900, speed: 205, oil: 137, coolant: 119, gLong: -1.05, gLat: 1.2, gear: 6, stage: 'D', demo: true },
    ];
    for (const u of ['us', 'metric']) {
        for (let ci = 0; ci < cars.length; ci++) {
            const drives = ci === 0 ? [] : [
                { at: Date.now() - 600000, live: ci === 2, s: { km: 12.34, moving: 1234, vAvg: 52, vMax: 131, gFwd: 0.42, gBrake: 0.81, gSide: 0.93, warm: 410 } },
                { at: Date.now() - 86400000, s: { km: 3.2, moving: 400, vAvg: 30, vMax: 70, warm: null } },
                { at: Date.now() - 2 * 86400000, s: {} },
            ];
            const h = H.load({ settings: { units: u }, car: cars[ci], drives });
            await h.started;
            await h.tab(3); await h.frame();
            layoutOk(h, 'Drive ' + u + ' #' + ci);
            ok(!!h.calls.radial && h.calls.radial.max === 8000 && h.calls.radial.limit === 7000, 'Drive: the rpm dial to 8000, red from 7000');
            if (ci === 1) ok(hasText(h, /Cold engine/) && hasText(h, /Keep under 3,500 rpm/), 'Drive: cold, the rev guide (' + h.last.texts.map((t) => t.s).join(' | ') + ')');
            if (ci === 2) ok(hasText(h, /Warming up/) && hasText(h, /Keep under 5,700 rpm/), 'Drive: warming, the guide climbs');
            if (ci === 3) ok(hasText(h, /Running hot/) && h.last.tabs.badges.some((b) => b && b.text === 'DEMO'), 'Drive: hot, and DEMO shown for demo data');
            if (ci === 2 && u === 'us') ok(hasText(h, /^60$/) || h.last.texts.some((t) => t.s === '60'), 'Drive: 96.5 km/h shows as 60 mph');
            // the Drive page draws on every tick (60 fps with the GPU renderer): its own JavaScript per frame
            const n0 = h.calls.images, t0 = process.hrtime();
            for (let i = 0; i < 600; i++) await h.loops[0]();
            const dt = process.hrtime(t0), ms = (dt[0] * 1e3 + dt[1] / 1e6) / 600;
            // (1.1.11) while the car moves (live data, over 3 km/h): 30 a second unless driveFps is 60; else every tick
            const movingLive = !cars[ci].demo && cars[ci].speed > 3, drew = h.calls.images - n0;
            if (!movingLive) ok(drew === 600, 'Drive: a frame on every tick');
            else {
                ok(drew <= Math.ceil(ms * 600 / 33) + 1, 'Drive moving: at most one frame in 33 ms (' + drew + ' in ' + (ms * 600).toFixed(0) + ' ms)');
                await h.settle(40);
                const k0 = h.calls.images; await h.loops[0]();
                ok(h.calls.images - k0 === 1, 'Drive moving: 33 ms on, the next frame');
            }
            if (movingLive && u === 'us') {
                // setting driveFps 60: every tick again
                const h6 = H.load({ settings: { units: u, driveFps: '60' }, car: cars[ci], drives });
                await h6.started; await h6.tab(3); await h6.frame();
                const m0 = h6.calls.images;
                for (let i = 0; i < 100; i++) await h6.loops[0]();
                ok(h6.calls.images - m0 === 100, 'Drive moving with driveFps 60: a frame on every tick');
            }
            ok(ms < 2, 'Drive: ' + ms.toFixed(3) + ' ms of 230i\'s own JavaScript a frame (budget 16.7 ms)');
            if (u === 'us' && ci === 2) console.log('  Drive page: ' + ms.toFixed(3) + ' ms of 230i\'s own code a frame, ' + h.last.ops + ' draw calls');
            await h.tab(4);
            ok(h.calls.watches.indexOf('de.bmw.infotainment.vehicle.TPMS') >= 0, 'Car: the tyres are read while it shows');
            h.handlers['de.bmw.infotainment.vehicle.TPMS'].statusTyrePressure({ actualValuePressureTyreFLH: 220, actualValuePressureTyreFRH: 250, actualValuePressureTyreRLH: 300, actualValuePressureTyreRRH: 65535 });
            h.handlers['de.bmw.infotainment.vehicle.TPMS'].statusTargetTyrePressure({ targetPressureTyreFLH: 250, targetPressureTyreFRH: 250, targetPressureTyreRLH: 250, targetPressureTyreRRH: 250 });
            h.handlers['de.bmw.infotainment.KombiIF'].statusRangeTankStatus({ mileageKilometre: 12000, range: 380, fluidLevelFuelTank: 55 });
            h.handlers['de.bmw.infotainment.vehicle.CDS'].statusBattery2({ conditionBatteryChargingCondition: 83 });
            h.handlers['de.bmw.infrastructure.EnvironmentalInformation'].ExteriorTemperature({ temperatureExterior: 140 });
            await h.settle(510); await h.frame();
            layoutOk(h, 'Car ' + u + ' #' + ci);
            ok(hasText(h, /^Low$/) && hasText(h, /^High$/) && hasText(h, /^OK$/) && hasText(h, /No reading yet/), 'Car: low, high, OK and no reading');
            ok(h.last.texts.some((t) => t.s === (u === 'us' ? '236' : '380')), 'Car: range ' + (u === 'us' ? '236 mi' : '380 km'));
            ok(h.last.texts.some((t) => t.s === (u === 'us' ? '86' : '30')), 'Car: outside ' + (u === 'us' ? '86 °F' : '30 °C'));
            await h.tab(5);
            ok(h.calls.shutdowns >= 1, 'Car left: the tyre watch shut');
            await h.settle(510); await h.frame();
            layoutOk(h, 'Trips ' + u + ' #' + ci);
            if (ci) {
                await h.press('drives-reset');
                ok(!h.calls.drivesReset, 'Clear drives, one press: nothing cleared');
                await h.frame();
                await h.press('drives-reset');
                ok(h.calls.drivesReset === 1, 'Clear drives, confirmed');
            } else ok(hasText(h, /once the engine has run/) && hasText(h, /None yet/), 'Trips: nothing yet');
        }
    }

    // ===== 5. the Modes page before the car has said its mode; a static page draws only on a change =====
    {
        const h = H.load({ settings: { lightsOwner: true }, mode: null });
        await h.started; await h.settle(5);
        await h.tab(2); await h.frame();
        ok(hasText(h, /Waiting for the car to say its driving mode/), 'Modes: waiting for the mode');
        layoutOk(h, 'Modes (no mode yet)');
        await h.tab(1); await h.frame();
        const n = h.calls.images;
        for (let i = 0; i < 60; i++) await h.loops[0]();
        ok(h.calls.images === n, 'a still Light page draws nothing new without a change (' + (h.calls.images - n) + ')');
        h.settings.set('nightDim', false);
        await h.loops[0]();
        ok(h.calls.images === n + 1, 'a setting changed: one new frame');
    }

    // ===== 6. two quick switch-ons start one engine; Stop all holds the lights =====
    {
        const h = H.load();
        await h.started;
        await Promise.all([h.bg.setOwner(true), h.bg.setOwner(true), h.bg.setOwner(true)]);
        ok(h.calls.lightsNew === 1 && h.calls.diag === 1, 'three quick switch-ons: one engine (' + h.calls.lightsNew + ')');
        ok(typeof h.panic === 'function', 'Stop all: listened for');
        h.panic(true);
        ok(h.calls.holds.some((x) => x[0] === 'panic' && x[1] === true), 'Stop all: the lights hold');
        h.panic(false);
        ok(h.calls.holds.some((x) => x[0] === 'panic' && x[1] === false), 'Stop all over: the lights go on');
        await h.bg.setOwner(false);
        ok(h.calls.block[h.calls.block.length - 1] === true && h.values.lightsOwner === false, 'off by the switch');
    }

    // ===== 7. the Home page: car wallpaper, M header, tiles that open the pages =====
    {
        const h = H.load();
        await h.started;
        await h.frame();
        ok((h.calls.pictures || []).some((q) => q.p && q.p.emblem) || hasText(h, /230i/), 'Home: the emblem (or the title) shows');
        layoutOk(h, 'Home');
        const keys = h.last.targets.map((x) => x.key);
        ok(['home-Lights', 'home-Drive', 'home-Modes', 'home-Car', 'home-Trips'].every((k) => keys.indexOf(k) >= 0), 'Home: a tile for each page (' + keys.join(', ') + ')');
        await h.press('home-Drive');
        await h.frame();
        ok(!!h.calls.radial, 'Home: the Drive tile opens the Drive page');
    }
    // the tiles' pictures (mc_tiles.js): each file there and whole; the tile's line under it; the old tile without one
    {
        const zlib = require('zlib');
        ['lights', 'drive', 'modes', 'car', 'trips', 'exhaust'].forEach((n) => {
            const f = path.join(H.APP, 'home-tile-' + n + '.pics');
            const b = fs.existsSync(f) ? zlib.inflateSync(fs.readFileSync(f)) : null;
            ok(!!b && b.length === 448 * 448 * 4, 'Home: home-tile-' + n + '.pics is 448 x 448 RGBA');
            ok(!!b && b[3] === 0 && b[(224 * 448 + 224) * 4 + 3] === 255, 'Home: ' + n + '\'s picture has see-through corners and is solid inside');
        });
        const h = H.load();
        await h.started;
        await h.frame();
        // (1.1.15) Bo's car and its badge beside the title, in place of the blue-to-red square; no background
        {
            const f = path.join(H.APP, 'home-emblem.pics'), b = fs.existsSync(f) ? zlib.inflateSync(fs.readFileSync(f)) : null;
            ok(!!b && b.length === 292 * 120 * 4 && b[3] === 0 && b[(60 * 292 + 146) * 4 + 3] === 255, 'Home: home-emblem.pics is 292 x 120 RGBA, see-through round the car, solid on it');
            const e = (h.calls.pictures || []).find((q) => q.p && q.p.emblem);
            ok(!!e && Math.abs(e.w / e.h - 292 / 120) < 0.02 && !hasText(h, /^230i$/) && !hasText(h, /^M Edition$/), 'Home: the emblem drawn at its own shape, alone (no 230i / M Edition title)');
            const g0 = H.load({ noTiles: true }); await g0.started; await g0.frame();
            ok(!(g0.calls.pictures || []).some((q) => q.p && q.p.emblem) && hasText(g0, /^230i$/), 'Home: without the emblem file, the title as before');
        }
        const tileName = (x) => x.last.texts.some((t) => t.s === 'Lights' && t.size === 34);
        ok(hasText(h, /^Ambient colour$/) && !tileName(h), 'Home: with pictures, each tile shows its line and no second name');
        const g = H.load({ noTiles: true });
        await g.started;
        await g.frame();
        ok(tileName(g) && hasText(g, /^Ambient colour$/), 'Home: without pictures, the drawn tiles come back');
        layoutOk(g, 'Home (no pictures)');
    }

    // 1.1.9: Home has no tabs at the top (the pages a tile opens have them, Home first), an Exhaust tile, and on a screen
    // wider than the page (iDrive 8, cv.place) it uses the width: all in what the screen shows, nothing past it
    {
        const h = H.load();
        await h.started;
        await h.frame();
        ok(!h.last.tabs, 'Home: no tab row drawn (' + JSON.stringify(h.last.tabs) + ')');
        ok(h.last.targets.some((x) => x.key === 'home-Exhaust'), 'Home: an Exhaust tile');
        ok(hasText(h, /^Off$/) && hasText(h, /^Tap to switch it on$/), 'Home, flap Disarmed: the tile says Off');
        ok(!h.last.targets.some((x) => /^home-flap-/.test(x.key)), 'Home, flap Disarmed: no flap buttons on Home');
        await h.press('home-Exhaust');
        await h.frame();
        ok(hasText(h, /Disarmed: nothing is sent to the car/), 'Home: the Exhaust tile opens the Exhaust page');
        ok(h.last.tabs && h.last.tabs.tabs.join() === 'Home,Lights,Modes,Drive,Car,Trips,Exhaust' && h.last.tabs.sel === 6, 'an inner page: every tab, Home first, its own lit (' + JSON.stringify(h.last.tabs) + ')');
        ok(h.calls.flap.presses.length === 0 && h.calls.flap.arms.length === 0, 'Home: the Exhaust tile only opens the page (nothing sent)');
        await h.tab(0);
        await h.frame();
        ok(!h.last.tabs, 'back on Home with the Home tab: no tabs again');
        // Lights: Interior and Exterior, one tab, a switch on both parts
        await h.tab(1);
        await h.frame();
        ok(h.last.buttons.some((b) => b.key === 'lights-interior' && b.on) && h.last.buttons.some((b) => b.key === 'lights-exterior' && !b.on), 'Lights: Interior lit, Exterior beside it');
        layoutOk(h, 'Lights (Interior)');
        await h.press('lights-exterior');
        await h.frame();
        ok(h.last.panels.some((q) => /^Sequence: /.test(q.title)), 'Lights > Exterior: the sequencer');
        ok(h.last.tabs.sel === 1 && h.last.buttons.some((b) => b.key === 'lights-exterior' && b.on), 'Lights > Exterior: the Lights tab lit, Exterior on the switch');
        layoutOk(h, 'Lights (Exterior)');
        await h.press('lights-interior');
        await h.frame();
        ok(h.last.panels.some((q) => q.title === 'Colour'), 'Lights > Interior: back to the ambient light');
    }
    {
        const h = H.load({ flapArmed: true });
        await h.started;
        await h.frame();
        layoutOk(h, 'Home (flap switched on)');
        ok(h.last.targets.some((x) => x.key === 'home-flap-open') && h.last.targets.some((x) => x.key === 'home-flap-oem'), 'Home, flap switched on: Open and Car\'s own');
        ok(!h.last.targets.some((x) => /^home-flap-(close|drive)$/.test(x.key)), 'Home: only Open and Car\'s own (the rest on the Exhaust page)');
        ok(hasText(h, /^Car's own$/), 'Home: the tile says the flap\'s state');
        await h.press('home-flap-open');
        await h.frame();
        ok(h.calls.flap.presses.join() === 'OPEN', 'Home: Open goes to the flap as the Exhaust page\'s Open does');
        ok(h.last.buttons.some((b) => b.key === 'home-flap-open' && b.primary), 'Home: Open lit once chosen');
        await h.press('home-flap-oem');
        ok(h.calls.flap.presses.join() === 'OPEN,OEM', 'Home: Car\'s own hands the flap back');
        ok(h.calls.flap.arms.length === 0, 'Home never switches the flap on or off');
        const p = H.load({ flapArmed: true, flapView: { panicked: true } });
        await p.started;
        await p.frame();
        ok(!p.last.targets.some((x) => /^home-flap-/.test(x.key)) && hasText(p, /^Stop all is on$/), 'Home, Stop all on: no flap buttons');
    }
    {
        const h = H.load();
        await h.started;
        h.canvas.place = { x: 0, y: 76, w: 2880, h: 764, full: true, scale: 1.419, ox: 305, oy: 26 };
        h.canvas.chrome = { tabs: null };
        await h.tab(0);
        await h.frame();
        ok(h.canvas.chrome.tabs && h.canvas.chrome.tabs.bare === true && h.canvas.chrome.tabs.tabs.length === 0, 'Home, iDrive 8: asks the kit for no header (bare)');
        ok(h.last.targets.some((x) => x.key === 'home-settings'), 'Home, iDrive 8: its own Settings button');
        await h.press('home-settings');
        ok(!h.calls.openSettings, 'Home, iDrive 8: Settings opens 230i\'s own Settings, not the kit\'s (1.1.14)');
        await h.tab(0);
        await h.frame();
        const M = require(path.join(H.APP, 'mc_model')), R = M.shownRect(h.canvas.place);
        ok(R.x0 < -200 && R.x1 > 1800, 'iDrive 8: the screen shows about 215 page px each side (' + R.x0 + '..' + R.x1 + ')');
        h.last.texts.forEach((t) => { if (t.s.trim()) ok(t.x >= R.x0 && t.x + t.w <= R.x1 && t.y - t.size * 0.8 >= R.top && t.y <= 520, 'Home, iDrive 8: "' + t.s + '" on the screen'); });
        h.last.targets.forEach((x) => ok(x.x >= R.x0 && x.x + x.w <= R.x1 && x.y >= R.top && x.y + x.h <= 520, 'Home, iDrive 8: ' + x.key + ' on the screen'));
        ok(R.free && R.top < -10 && (h.calls.pictures || []).some((q) => q.p && q.p.emblem && q.y < 60), 'Home, iDrive 8: the emblem up in the header row');
        const tl = h.last.targets.filter((x) => /^home-[A-Z]/.test(x.key)).sort((a, b) => a.x - b.x);
        ok(tl.length === 6 && tl[0].x < 0 && tl[5].x + tl[5].w > 1600, 'Home, iDrive 8: the six tiles use the width past the page both sides');
        ok(tl.every((x, i) => !i || x.x >= tl[i - 1].x + tl[i - 1].w + 10), 'Home, iDrive 8: the tiles apart');
        const album = h.last.buttons.find((b) => b.key === 'cluster-photo-toggle');
        const setb = h.last.buttons.find((b) => b.key === 'home-settings');
        ok(album && setb && setb.x + setb.w <= R.x1 && setb.x + setb.w > 1600 && album.x + album.w < setb.x, 'Home, iDrive 8: Settings at the right edge, the photo album switch beside it');
        await h.tab(3);
        await h.frame();
        // the inner pages on iDrive 8 (Pit Wall, mc_pitwall.js): the whole screen, no kit header, a side menu at the left
        ok(!!h.calls.radial && h.canvas.chrome.tabs.bare === true && h.canvas.chrome.tabs.tabs.length === 0, 'Drive, iDrive 8: no kit header (bare)');
        ok(h.canvas.rail && h.canvas.rail.items.join() === 'Home,Lights,Modes,Drive,Car,Trips,Exhaust,Settings' && h.canvas.rail.sel === 3,
            'Drive, iDrive 8: the side menu, every page and Settings, Drive lit (' + JSON.stringify(h.canvas.rail) + ')');
        const PW = require(path.join(H.APP, 'mc_pitwall')), m = PW.layout(R);
        const ps = h.last.panels;
        ok(ps.length === 3 && ps.every((q) => { const x0 = m.ox + m.s * q.x, x1 = m.ox + m.s * (q.x + q.w), y0 = m.oy + m.s * q.y, y1 = m.oy + m.s * (q.y + q.h);
            return x0 >= R.x0 + PW.RAIL && x1 <= R.x1 && y0 >= R.top && y1 <= 520; }), 'Drive, iDrive 8: the panels right of the side menu, all on the screen');
        const right = Math.max.apply(null, ps.map((q) => m.ox + m.s * (q.x + q.w))), left = Math.min.apply(null, ps.map((q) => m.ox + m.s * q.x));
        const top = Math.min.apply(null, ps.map((q) => m.oy + m.s * q.y)), bottom = Math.max.apply(null, ps.map((q) => m.oy + m.s * (q.y + q.h)));
        ok(right > R.x1 - 30 && left < R.x0 + PW.RAIL + 40 && top < R.top + 20 && bottom > 505, 'Drive, iDrive 8: the page fills the screen beside the menu (' + [left, right, top, bottom].map(Math.round).join() + ')');
        ok(h.calls.fontsGiven && h.calls.fontsGiven.join() === 'pw_label,pw_bold,pw_num,pw_gear', 'the Pit Wall fonts handed to the kit (' + h.calls.fontsGiven + ')');
        ok(h.last.texts.some((q) => q.font === 'pw_num') && !h.last.texts.some((q) => q.font === 'label' || q.font === 'num'), 'Drive, iDrive 8: in the Pit Wall lettering');
        await h.press('rail-car');
        await h.frame();
        ok(h.last.panels.some((q) => q.title === 'Range and fuel') && h.canvas.rail.sel === 4, 'the side menu opens Car');
        await h.press('rail-settings');
        await h.frame();
        // (1.1.14) 230i's own Settings: the whole screen with the side menu, the settings a page at a time, the pages
        ok(!h.calls.openSettings && h.canvas.rail.sel === 7 && h.canvas.chrome.tabs.bare === true, 'the side menu opens 230i\'s own Settings (no kit header)');
        ok(h.last.panels.some((q) => q.title === 'Settings') && h.last.panels.some((q) => q.title === 'Pages'), 'Settings: the settings and the pages');
        const sp = h.last.panels, sr = Math.max.apply(null, sp.map((q) => m.ox + m.s * (q.x + q.w))), sl = Math.min.apply(null, sp.map((q) => m.ox + m.s * q.x));
        ok(sr > R.x1 - 30 && sl < R.x0 + PW.RAIL + 40, 'Settings, iDrive 8: fills the screen beside the menu');
        ok(h.find('set-units') && !h.find('set-lightsOwner') && h.last.buttons.filter((x) => /^set-[a-z]/i.test(x.key) && !/^set-(next|prev)$/.test(x.key)).length === 6, 'Settings: six settings a page (hidden ones left out)');
        await h.press('set-next'); await h.frame();
        const night = h.settings.values.nightDim;
        await h.press('set-nightDim');
        ok(h.settings.values.nightDim === !night, 'Settings: a switch turns with a tap');
        await h.frame();
        await h.press('set-prev'); await h.frame();
        await h.press('set-units'); await h.frame();
        ok(h.find('opt-units-metric') && h.find('opt-back'), 'Settings: a choice opens its values');
        await h.press('opt-units-metric'); await h.frame();
        ok(h.settings.values.units === 'metric' && !h.find('opt-units-metric') && h.find('page-health'), 'Settings: a value picked, back to the pages');
        h.settings.set('units', 'us');
        await h.press('set-next'); await h.frame();
        ok(!h.find('set-units') && h.last.buttons.some((b) => /^set-/.test(b.key)), 'Settings: Next shows the next rows');
        ok(h.find('page-health') && h.find('page-trip-summary') && h.find('page-qr-log-short') && h.find('page-qr-log'), 'Settings: Health, Trip summary and both QR logs');
        await h.press('page-health'); await h.frame();
        ok(h.canvas.rail.sel === 7 && h.last.texts.some((q) => q.s === 'Health') && h.last.targets.some((x) => /^sheet-/.test(x.key)), 'Settings > Health: 230i\'s own page, full screen, with the side menu');
        const back = h.last.targets.filter((x) => /^sheet-/.test(x.key)).pop();
        await h.press(back.key); await h.settle(1); await h.frame();
        ok(h.last.panels.some((q) => q.title === 'Pages'), 'Settings > Health: Back comes back to Settings');
        await h.press('page-trip-summary'); await h.frame();
        ok(h.last.texts.some((q) => q.s === 'Trip summary'), 'Settings > Trip summary: 230i\'s own page');
        await h.press('rail-settings'); await h.frame(); await h.press('set-next'); await h.frame();
        await h.press('page-qr-log-short'); await h.frame();
        ok(h.canvas.rail.sel === 7 && h.last.texts.some((q) => /QR log/.test(q.s)) && !(h.calls.kitSheets || []).length, 'Settings > QR log: short: 230i\'s own page');
        await h.press('rail-settings'); await h.frame(); await h.press('set-next'); await h.frame();
        await h.press('page-qr-log'); await h.frame();
        ok((h.calls.kitSheets || []).length === 1, 'Settings > QR log: the whole log on the kit\'s own screen');
        await h.press('rail-settings'); await h.frame(); await h.press('set-next'); await h.frame();
        ok(h.find('page-stop-all') && h.find('page-settings-history'), 'Settings: the kit\'s Stop all and Settings history');
        await h.press('page-stop-all'); await h.frame();
        ok(h.calls.stopPressed === 1 && h.last.panels.some((q) => q.title === 'Pages'), 'Settings: Stop all pressed (the kit asks for a second press)');
        await h.press('rail-home');
        await h.frame();
        ok(!h.canvas.rail && h.last.targets.some((x) => x.key === 'home-settings'), 'the side menu goes back Home');
        await h.press('home-Lights');
        await h.frame();
        const tx = h.last.targets.find((x) => x.key === 'lights-exterior');
        const bx = h.last.buttons.find((x) => x.key === 'lights-exterior');
        ok(tx && bx && tx.x > R.x0 + PW.RAIL && Math.abs(tx.x - (m.ox + m.s * bx.x)) < 2 && Math.abs(tx.w - m.s * bx.w) < 2, 'Lights, iDrive 8: the buttons where they are drawn (scaled)');
        h.canvas.place = null; h.canvas.chrome = null;
    }
    // (1.1.11) the head unit on again after its sleep: the ambient writes wait for its link, then go on
    {
        const h = H.load({ settings: { lightsOwner: true } });
        await h.started; await h.settle(5);
        const w = () => h.calls.holds.filter((x) => x[0] === 'wake');
        h.power(true);
        ok(w().length === 0, 'wake: the head unit on at the start: no wait');
        h.power(false); h.power(true);
        ok(w().length === 1 && w()[0][1] === true, 'wake: on again after off: the writes wait');
        await h.settle(1200);
        ok(w().length === 1, 'wake: still waiting 1.2 s on');
        await h.settle(500);
        ok(w().length === 2 && w()[1][1] === false, 'wake: writing again after ' + 1500 + ' ms');
        ok(h.calls.logs.some((l) => /writes wait 1500 ms for its link/.test(l[1])) && h.calls.logs.some((l) => /writing again after the wake \(\d+ ms\)/.test(l[1])), 'wake: both in the log');
        const h2 = H.load({ settings: { lightsOwner: true }, diagAvailable: false });
        await h2.started; await h2.settle(5);
        h2.power(false); h2.power(true);
        await h2.settle(2500);
        const w2 = h2.calls.holds.filter((x) => x[0] === 'wake');
        ok(w2.length === 1, 'wake: the link not there yet: still waiting');
        h2.bg.engineOn().diag.available = true;
        await h2.settle(400);
        ok(h2.calls.holds.filter((x) => x[0] === 'wake').length === 2, 'wake: the link there: writing again');
    }
    // (1.1.11) the trip summary: told the car's state and modes by the background part
    {
        const h = H.load();
        await h.started;
        ok(!!h.bg.trips && typeof h.bg.trips.state === 'function', 'trips: the background part keeps one');
    }
    {
        // a finger on the colour ring where iDrive 8 draws it (scaled) picks the hue under it
        const look = { kind: 'solid', upper: { rgb: [30, 170, 255], bright: 80 }, lower: { rgb: [30, 170, 255], bright: 80 }, speed: 2 };
        const h = H.load({ settings: { lightsOwner: true, on: true, look }, lightState: 'ours' });
        await h.started; await h.settle(5);
        h.canvas.place = { x: 0, y: 76, w: 2880, h: 764, full: true, scale: 1.419, ox: 305, oy: 26 };
        h.canvas.chrome = { tabs: null };
        await h.tab(1); await h.frame();
        const M = require(path.join(H.APP, 'mc_model')), PW = require(path.join(H.APP, 'mc_pitwall')), m = PW.layout(M.shownRect(h.canvas.place));
        const mid = (M.RING.r + M.RING.R) / 2, n = h.calls.setLook.length;
        h.touch(1, m.ox + m.s * (M.RING.cx + mid), m.oy + m.s * M.RING.cy);       // the ring's right: hue 90
        h.touch(3, m.ox + m.s * (M.RING.cx + mid), m.oy + m.s * M.RING.cy);
        const got = h.calls.setLook.slice(n).map((x) => x.upper && x.upper.rgb).filter(Boolean).pop();
        ok(got && got[0] > 100 && got[1] > 200 && got[2] < 60, 'Lights, iDrive 8: the ring answers where it is drawn (' + JSON.stringify(got) + ')');
    }
    // the rows in Settings: Health and the short QR log (the kit's full one stays)
    {
        const h = H.load();
        await h.started;
        const rows = (h.rows || []).map((r) => r.label);
        ok(rows.join() === 'Cluster Performance,Health,Trip summary,QR log: short', 'Settings: Cluster Performance, Health, Trip summary and QR log: short (' + rows.join() + ')');
        const sh = h.rows.find(r=>r.label === 'Health').open();
        ok(sh && typeof sh.draw === 'function' && sh.title === 'Health' && sh.press() === 'close' && sh.back() === 'close', 'Settings > Health: a sheet, Back closes it');
    }
    // the wallpaper's edge colour (main.js fills the screen beside the picture with it) is the picture's own edges
    {
        const zlib = require('zlib'), D = require(path.join(H.APP, 'wallpaper_data')), b = zlib.inflateSync(Buffer.from(D.b64, 'base64'));
        const edge = fs.readFileSync(path.join(H.APP, 'wallpaper.js'), 'utf8').match(/const edge = '#([0-9a-f]{6})'/)[1];
        const hex = (x, y) => { const i = (y * D.w + x) * 4; return [b[i], b[i + 1], b[i + 2]].map((v) => ('0' + v.toString(16)).slice(-2)).join(''); };
        let same = true;
        for (let y = 0; y < D.h; y++) if (hex(0, y) !== edge || hex(D.w - 1, y) !== edge) same = false;
        ok(same, 'Home: the grey beside the M logo picture is the colour of its left and right edges (#' + edge + ')');
    }

    // ===== 8. the Exhaust page: Disarmed until confirmed here, then Open / Close / Car's own / Drive mode =====
    {
        const h = H.load();
        await h.started;
        await h.tab(6);
        await h.frame();
        ok(h.calls.flap && h.calls.flap.armed === false, 'Exhaust: Disarmed by default');
        ok(hasText(h, /Disarmed: nothing is sent to the car/), 'Exhaust: says nothing is sent');
        ok(h.last.buttons.some((b) => b.key === 'flap-arm' && b.confirm && b.primary), 'Exhaust: the switch-on button asks to confirm');
        ok(!h.last.targets.some((x) => /^flap-(open|close|oem|drive)$/.test(x.key)), 'Exhaust, Disarmed: no flap buttons to press');
        layoutOk(h, 'Exhaust (Disarmed)');
        await h.press('flap-arm');
        ok(h.calls.flap.arms.length === 0, 'Exhaust: a first press only asks to confirm');
        await h.frame();
        await h.press('flap-arm');
        ok(h.calls.flap.arms.join() === 'true', 'Exhaust: the second press arms it');
        await h.frame();
        ok(['flap-open', 'flap-close', 'flap-oem', 'flap-drive', 'flap-disarm'].every((k) => !!h.find(k)), 'Exhaust, Armed: the four modes and the switch-off');
        ok(hasText(h, /Armed: the engine unit answers/), 'Exhaust, Armed: says the engine unit answers');
        layoutOk(h, 'Exhaust (Armed)');
        for (const [k, m] of [['flap-open', 'OPEN'], ['flap-close', 'CLOSED'], ['flap-oem', 'OEM'], ['flap-drive', 'DRIVE']]) {
            await h.press(k); await h.frame();
            ok(h.calls.flap.presses[h.calls.flap.presses.length - 1] === m, 'Exhaust: ' + k + ' asks for ' + m);
            ok(h.last.buttons.some((b) => b.key === k && b.primary), 'Exhaust: ' + k + ' lit once chosen');
        }
        await h.press('flap-disarm'); await h.frame();
        ok(h.calls.flap.arms.join() === 'true,false' && h.calls.flap.armed === false, 'Exhaust: switched off by its button');
        ok(!h.last.targets.some((x) => /^flap-(open|close|oem|drive)$/.test(x.key)), 'Exhaust, switched off: no flap buttons again');
    }
    {
        const h = H.load({ flapArmed: true, flapView: { confirmed: 'UNKNOWN', dme: null, blocked: true, note: { text: 'Close paused above 4,000 rpm \u00b7 the car has the flap', warn: true } } });
        await h.started;
        await h.tab(6);
        await h.frame();
        ok(hasText(h, /looking for the engine unit/) && hasText(h, /Close paused above 4,000 rpm/), 'Exhaust: searching and the rpm guard are said');
        ok(!hasText(h, /does not take the flap command/), 'Exhaust: no engine unit yet is not called a refusal');
        layoutOk(h, 'Exhaust (searching)');
    }
    {
        const h = H.load({ flapArmed: true, flapView: { confirmed: 'UNKNOWN', accepted: false, blocked: true } });
        await h.started;
        await h.tab(6);
        await h.frame();
        ok(hasText(h, /does not take the flap command/) && hasText(h, /not taken/), 'Exhaust: a refusing engine unit and an ask it did not take are said');
        ok(!hasText(h, /Accepted by the engine unit/), 'Exhaust: a refused ask is not called accepted');
        layoutOk(h, 'Exhaust (refused)');
    }
    {
        // a G42: the engine unit accepts Open but its read-back never says where the flap is
        const h = H.load({ flapArmed: true, flapView: { requested: 'OPEN', accepted: true, confirmed: 'UNKNOWN' } });
        await h.started;
        await h.tab(6);
        await h.frame();
        ok(bigWord(h) === 'Open', 'Exhaust: an accepted Open shows as Open, not as not known (' + bigWord(h) + ')');
        ok(!hasText(h, /no read-back/), 'Exhaust: no "Not known" for an accepted command');
        ok(hasText(h, /Accepted by the engine unit \(it does not report the position\)/), 'Exhaust: says it was accepted, not read back');
        ok(h.calls.stats === 1, 'the processor and memory line is started once, at the start');
        layoutOk(h, 'Exhaust (accepted)');
    }
    {
        const h = H.load({ flapArmed: true, flapView: { requested: 'OEM', accepted: true, confirmed: 'UNKNOWN' } });
        await h.started;
        await h.tab(6);
        await h.frame();
        ok(bigWord(h) === 'Car\'s own' && hasText(h, /Accepted by the engine unit/), 'Exhaust: an accepted hand-back shows as the car\'s own');
    }
    {
        const h = H.load({ flapArmed: true, flapView: { requested: 'OPEN', accepted: true, confirmed: 'CLOSED' } });
        await h.started;
        await h.tab(6);
        await h.frame();
        ok(bigWord(h) === 'Closed' && !hasText(h, /Accepted by the engine unit/), 'Exhaust: a read-back wins over the accepted command');
    }

    // ===== 9. the Exterior page: the sequencer, off until confirmed here; Play only parked (P, 0, live) =====
    {
        const h = H.load();
        await h.started;
        const diag0 = h.calls.diag;
        await h.tab(7);
        await h.frame();
        ok(h.values.extArm === 'off', 'Exterior: off by default');
        ok(!h.calls.lamps && h.calls.diag === diag0, 'Exterior, off: no lamps made and no diagnostic link');
        ok(hasText(h, /Switched off: nothing is sent to the car/), 'Exterior, off: says nothing is sent');
        ok(h.last.buttons.some((b) => b.key === 'seq-play' && b.busy), 'Exterior, off: Play can\'t be pressed');
        ok(!h.find('seq-play'), 'Exterior, off: no Play target');
        ok(h.last.buttons.some((b) => b.key === 'ext-arm' && b.confirm && b.primary), 'Exterior: the switch-on button asks to confirm');
        ok(!!h.find('seq-cellhigh-0') && !!h.find('seq-slot5'), 'Exterior, off: the grid and the six sequences can be edited (nothing goes out)');
        ok(!h.find('seq-cellfog-0') && !h.find('seq-cellrearFog-0') && !!h.find('seq-cellreverse-0'), 'Exterior: before the check, the lights every G42 has (no fog lights)');
        ok(hasText(h, /^Sequence: 230i Welcome/) && hasText(h, /^Your 230i$/), 'Exterior: the G42\'s own sequences and picture');
        ok(hasText(h, /Check my lights flashes each outside light once/), 'Exterior: says the check flashes the lights');
        layoutOk(h, 'Exterior (off)');
        // the grid edits the sequence, saved in the data folder
        const before = h.last.texts.length;
        await h.press('seq-cellhigh-1');
        await h.frame();
        const fs = require('fs'), path = require('path');
        const saved = JSON.parse(fs.readFileSync(path.join(h.ctx.dataDir, 'exterior_presets.json'), 'utf8'));
        ok(Array.isArray(saved) && saved.length === 6 && saved[0].beats[1].indexOf('high') >= 0 !== (require(path.join(H.APP, 'mc_exterior.js')).G42_DEFAULTS[0].beats[1].indexOf('high') >= 0), 'Exterior: a tapped cell switches that light in that beat, saved');
        ok(before > 0, 'Exterior: drawn');
        ok(hasText(h, /^Sequence: Mine 1/), 'Exterior: a slot you changed is named yours');
        // your own sequence from nothing: Clear asks, the second press empties the grid
        await h.press('ext-clear');
        let kept = JSON.parse(fs.readFileSync(path.join(h.ctx.dataDir, 'exterior_presets.json'), 'utf8'));
        ok(kept[0].beats.some((b) => b.length), 'Exterior: a first Clear press only asks to confirm');
        await h.frame();
        ok(h.last.buttons.some((b) => b.key === 'ext-clear' && b.label === 'Confirm'), 'Exterior: Clear says Confirm');
        await h.press('ext-clear');
        await h.frame();
        kept = JSON.parse(fs.readFileSync(path.join(h.ctx.dataDir, 'exterior_presets.json'), 'utf8'));
        ok(kept[0].beats.every((b) => !b.length) && kept[0].name === 'Mine 1', 'Exterior: Clear empties this slot, named yours, saved');
        ok(kept[1].beats.some((b) => b.length), 'Exterior: Clear leaves the other slots');
        await h.press('seq-cellbrake-0'); await h.press('seq-cellbrake-4'); await h.press('seq-cellhigh-2');
        kept = JSON.parse(fs.readFileSync(path.join(h.ctx.dataDir, 'exterior_presets.json'), 'utf8'));
        ok(kept[0].beats[0].join() === 'brake' && kept[0].beats[4].join() === 'brake' && kept[0].beats[2].join() === 'high', 'Exterior: your own beats, tapped in, kept');
        layoutOk(h, 'Exterior (your own)');
        await h.press('seq-slot2');
        await h.frame();
        ok(hasText(h, /^Sequence: M Pulse/), 'Exterior: a sequence picked by its tab');
        await h.press('seq-effect');
        await h.frame();
        ok(hasText(h, /^Sequence: Wig-Wag/), 'Exterior: Effect fills the slot');
        // switched on: one press asks, the second confirms; then the body controller is looked for (reads only)
        await h.press('ext-arm');
        ok(h.values.extArm === 'off' && !h.calls.lamps, 'Exterior: a first press only asks to confirm');
        await h.frame();
        await h.press('ext-arm');
        await h.settle(5);
        await h.frame();
        ok(h.values.extArm === 'on' && h.calls.lamps && h.calls.lamps.finds === 1 && h.calls.diag === diag0 + 1, 'Exterior: confirmed: one link, the body controller looked for once');
        ok(h.calls.lamps.plays.length === 0, 'Exterior: switching on plays nothing');
        // not parked (no live Park / speed reading): Play stays blocked and says why
        ok(h.last.buttons.some((b) => b.key === 'seq-play' && b.busy) && !h.find('seq-play'), 'Exterior, on but not known parked: Play can\'t be pressed');
        ok(hasText(h, /Reading the gear and speed|No live data|Put the car in P|standing still/), 'Exterior: says what it waits for');
        ok(!!h.find('ext-disarm'), 'Exterior, on: a switch-off');
        ok(h.values.extLever === false && !!h.find('ext-stalk'), 'Exterior: stalk start off by default, its switch there');
        await h.press('ext-stalk'); await h.frame();
        ok(h.values.extLever === true && h.last.buttons.some((b) => b.key === 'ext-stalk' && b.label === 'Stalk start: On'), 'Exterior: stalk start switched on');
        layoutOk(h, 'Exterior (stalk on)');
        await h.press('ext-stalk'); await h.frame();
        ok(h.last.buttons.some((b) => b.key === 'ext-check' && b.busy && b.confirm) && !h.find('ext-check'), 'Exterior, not parked: Check my lights can\'t be pressed, and asks to confirm');
        layoutOk(h, 'Exterior (on, not parked)');
        // the gate: every check, in order
        const gate = h.calls.lamps.o.allowed;
        ok(typeof gate === 'function' && !!gate('sequence'), 'Exterior: the lamps\' gate says no while not parked');
        // switched off
        await h.press('ext-disarm');
        await h.frame();
        ok(h.values.extArm === 'off' && /Switched off/.test(gate('sequence')), 'Exterior: switched off, the gate says so');
        ok(h.last.buttons.some((b) => b.key === 'ext-arm'), 'Exterior: the switch-on button again');
    }
    {
        // a body controller without the light functions: said, with Look again
        const h = H.load({ settings: { extArm: 'on' }, lampKind: 'bdc' });
        await h.started;
        await h.settle(5);
        await h.tab(7);
        await h.settle(400);        // 1.1.8: switched on at the start, the body controller is looked for once the page opens
        await h.frame();
        ok(hasText(h, /no light functions/) && !!h.find('ext-look') && !!h.find('ext-disarm'), 'Exterior: a car that can\'t is said, with Look again and Switch off');
        layoutOk(h, 'Exterior (cannot)');
    }

    console.log((fails ? 'FAILED ' : 'ok ') + (checks - fails) + '/' + checks + ' checks (screens, the light switch)');
    process.exit(fails ? 1 : 0);      // (the light engine's retry timers would keep the test running)
})().catch((e) => { console.log('FAIL crashed: ' + (e && e.stack || e)); process.exit(1); });
