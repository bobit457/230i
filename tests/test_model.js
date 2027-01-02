'use strict';
// 230i's pure parts: the page geometry and what a touch means, colours, the warm-up, tyres, units.
//   node tests/test_model.js
const path = require('path');
const APP = path.join(__dirname, '..', 'apps', 'm230i_cabin');
const M = require(path.join(APP, 'mc_model'));
const U = require(path.join(APP, 'mc_units'));

let fails = 0, checks = 0;
const ok = (c, msg) => { checks++; if (!c) { fails++; console.log('FAIL ' + msg); } };
const near = (a, b, e) => Math.abs(a - b) <= (e || 1e-6);

// ---- the ring: every hue round-trips through a point on it; the centre and far away are not on it ----
for (let h = 0; h < 360; h += 7.5) {
    const p = M.ringPoint(h);
    ok(M.ringAt(p[0], p[1]), 'hue ' + h + ' point is on the ring');
    ok(near(M.hueAt(p[0], p[1]), h, 1e-6) || near(Math.abs(M.hueAt(p[0], p[1]) - h), 360, 1e-6), 'hue ' + h + ' round trip');
}
ok(!M.ringAt(M.RING.cx, M.RING.cy), 'the ring\'s centre is not the ring');
ok(!M.ringAt(M.RING.cx + M.RING.R + 40, M.RING.cy), 'well outside the ring');
ok(near(M.hueAt(M.RING.cx, M.RING.cy - 150), 0) && near(M.hueAt(M.RING.cx + 150, M.RING.cy), 90) && near(M.hueAt(M.RING.cx, M.RING.cy + 150), 180), 'hue 0 top, 90 right, 180 bottom');

// ---- the slider: 5 to 100 %, clamped, monotonic, round trip ----
ok(M.brightAt(M.SLIDER.x - 100) === 5 && M.brightAt(M.SLIDER.x + M.SLIDER.w + 100) === 100, 'brightness clamps to 5..100');
let last = 0;
for (let x = M.SLIDER.x; x <= M.SLIDER.x + M.SLIDER.w; x += 11) { const b = M.brightAt(x); ok(b >= last, 'brightness rises with x'); last = b; }
[5, 20, 50, 80, 100].forEach((b) => ok(M.brightAt(M.sliderX(b)) === b, 'slider round trip ' + b));
ok(M.sliderAt(M.SLIDER.x + 10, M.SLIDER.y + 10) && !M.sliderAt(M.SLIDER.x, M.SLIDER.y - 60), 'slider hit area');
ok(!M.sliderAt(M.RING.cx, M.RING.cy) && !M.ringAt(M.SLIDER.x + 100, M.SLIDER.y + 18), 'ring and slider do not overlap');

// ---- swatches: inside the Light page's right panel (600..1576, 44..512), apart, the M colours first ----
const rs = M.swatchRects();
ok(rs.length === 8 && rs[0].name === 'M Light Blue' && rs[1].name === 'M Blue' && rs[2].name === 'M Red', 'M colours first');
rs.forEach((r, i) => {
    ok(r.x >= 620 && r.x + r.w <= 1560 && r.y >= 60 && r.y + r.h + 30 <= 420, r.name + ' inside the panel, above the bottom row');
    if (i) ok(r.x >= rs[i - 1].x + rs[i - 1].w + 16, r.name + ' apart from the one before');
    ok(!M.sliderAt(r.x + r.w / 2, r.y + r.h / 2), r.name + ' not under the slider');
});
ok(M.swatchOf([30, 170, 255]) === 'M Light Blue' && M.swatchOf([31, 168, 255]) === 'M Light Blue' && M.swatchOf([10, 10, 10]) === null && M.swatchOf(null) === null, 'swatchOf');
M.SWATCHES.forEach((s) => ok(s[1].every((v) => v >= 0 && v <= 255 && v !== 255 || v === 255), s[0] + ' rgb in range'));
ok(M.hex([30, 170, 255]) === '#1eaaff' && M.hex([300, -4, 7.6]) === '#ff0008', 'hex');
ok(M.shade([200, 100, 0], 100).join() === '200,100,0' && M.shade([200, 100, 0], 0).every((v, i) => v === Math.round([200, 100, 0][i] * 0.18)), 'shade keeps a dim colour visible');

// ---- looks: a part takes a colour or a brightness, the other part stays; never below 5 % ----
const base = { kind: 'solid', upper: { rgb: [1, 2, 3], bright: 40 }, lower: { rgb: [4, 5, 6], bright: 60 }, speed: 2 };
let r = M.withPart(base, 'upper', [9, 9, 9], null);
ok(r.upper.rgb.join() === '9,9,9' && r.upper.bright === 40 && r.lower.rgb.join() === '4,5,6' && r.lower.bright === 60, 'upper only');
r = M.withPart(base, 'lower', null, 90);
ok(r.lower.bright === 90 && r.upper.bright === 40 && r.lower.rgb.join() === '4,5,6', 'lower brightness only');
r = M.withPart(base, 'all', [7, 7, 7], 2);
ok(r.upper.rgb.join() === '7,7,7' && r.lower.rgb.join() === '7,7,7' && r.upper.bright === 5 && r.lower.bright === 5, 'all, clamped to 5');
ok(base.upper.rgb.join() === '1,2,3' && base.lower.bright === 60, 'the old look is not changed');
r = M.withPart({ upper: { rgb: [1, 1, 1] }, lower: { rgb: [2, 2, 2] } }, 'all', [3, 3, 3], null);
ok(r.upper.bright === 80 && r.lower.bright === 80, 'a look without brightness gets 80');
const sl = M.solidLook([1, 2, 3], 130, 3);
ok(sl.kind === 'solid' && sl.upper.bright === 100 && sl.lower.rgb.join() === '1,2,3' && sl.speed === 3 && sl.upper.rgb !== sl.lower.rgb, 'solidLook');

// ---- the warm-up and its rev guide (Warm-Up's limitFor) ----
ok(M.revGuide(null, 80, 3500, 7000) === null, 'no oil: no guide');
ok(M.revGuide(20, 80, 3500, 7000) === 3500 && M.revGuide(30, 80, 3500, 7000) === 3500, 'cold: the cold limit');
ok(M.revGuide(55, 80, 3500, 7000) === 5300 && M.revGuide(80, 80, 3500, 7000) === 7000 && M.revGuide(120, 80, 3500, 7000) === 7000, 'climbs to the redline');
ok(M.revGuide(50, 80, 9000, 7000) === 7000, 'a cold limit over the redline is the redline');
let prev = 0;
for (let o = 0; o <= 100; o += 2) { const g = M.revGuide(o, 80, 3500, 6500); ok(g >= prev && g % 100 === 0 && g <= 6500, 'guide rises in whole hundreds at ' + o); prev = g; }
ok(M.warmState(null, null, 80).state === 'none' && M.warmState(30, 40, 80).state === 'cold' && M.warmState(60, 80, 80).state === 'warming'
    && M.warmState(80, 90, 80).state === 'warm' && M.warmState(136, 90, 80).state === 'hot' && M.warmState(100, 119, 80).state === 'hot'
    && M.warmState(null, 119, 80).state === 'hot' && M.warmState(null, 60, 80).state === 'none', 'warm states');

// ---- tyres: only the ratio ----
ok(M.tyreState(230, 250).state === 'ok' && M.tyreState(220, 250).state === 'low' && M.tyreState(300, 250).state === 'high' && M.tyreState(null, 250).state === 'none'
    && M.tyreState(230, 0).state === 'none' && M.tyreState(250, 250).pct === 100, 'tyre states');

// ---- small things ----
ok(M.commas(4500) === '4,500' && M.commas(999) === '999' && M.commas(1234567) === '1,234,567' && M.commas(-1200) === '-1,200' && M.commas(null) === '--', 'commas');
ok(M.stale(undefined, 1000) && M.stale(0, 40000, 30000) && !M.stale(10000, 20000, 30000), 'stale');
ok(M.TABS.length === 10 && M.P.settings === 8 && M.P.sheet === 9 && M.tabOf(8) === 7 && M.tabOf(9) === 7 && M.P.home === 0 && M.P.light === 1 && M.P.trips === 5 && M.P.exhaust === 6 && M.TABS[6] === 'Exhaust' && M.P.exterior === 7 && M.TABS[7] === 'Exterior', 'tabs');

// ---- units ----
ok(near(U.speed(100, 'us'), 62.137, 0.001) && U.speed(100, 'metric') === 100 && U.speed(null, 'us') === null && U.speed(NaN, 'us') === null, 'speed');
ok(U.temp(0, 'us') === 32 && U.temp(100, 'us') === 212 && U.temp(80, 'metric') === 80 && U.temp(undefined, 'us') === null, 'temperature');
ok(near(U.dist(1.609344, 'us'), 1) && U.dist(5, 'metric') === 5, 'distance');
ok(U.speedUnit('us') === 'mph' && U.speedUnit('metric') === 'km/h' && U.tempUnit(undefined) === '°F' && U.distUnit('metric') === 'km', 'unit names (US unless metric)');
ok(U.clock(0) === '0:00' && U.clock(65000) === '1:05' && U.clock(3600000) === '1:00' && U.clock(3725000) === '1:02' && U.clock(-1) === '--' && U.clock(null) === '--', 'clock');

// ---- shownRect: what the screen shows of the page (iDrive 8's wider screen), the page itself without a place ----
{
    const r0 = M.shownRect(null);
    ok(r0.x0 === 0 && r0.x1 === M.W, 'shownRect: no place, the page');
    ok(M.shownRect({ full: false, scale: 1, w: 1600, ox: 0 }).x1 === M.W, 'shownRect: the standard layout, the page');
    const r8 = M.shownRect({ x: 0, y: 76, w: 2880, h: 764, full: true, scale: 1.419, ox: 305, oy: 26 });
    ok(r8.x0 === -215 && r8.x1 === 1815, 'shownRect: iDrive 8 (' + r8.x0 + '..' + r8.x1 + ')');
    const r7 = M.shownRect({ x: 0, y: 0, w: 1920, h: 720, full: true, scale: 1.1, ox: 90, oy: 10 });
    ok(r7.x0 <= 0 && r7.x1 >= M.W && r7.x0 >= -M.SIDE_MAX && r7.x1 <= M.W + M.SIDE_MAX, 'shownRect: iDrive 7 inside its limits');
    const rx = M.shownRect({ w: 9000, full: true, scale: 0.5, ox: 4000 });
    ok(rx.x0 === -M.SIDE_MAX && rx.x1 === M.W + M.SIDE_MAX, 'shownRect: at most SIDE_MAX a side');
}

// ---- mc_stats: the processor and memory line, from a folder made like /proc ----
{
    const fs = require('fs'), os = require('os');
    const Module = require('module'), load = Module._load, KIT = path.join(__dirname, '..', 'kit', 'runtime');
    Module._load = function (req, parent, isMain) {             // the app's ./kit/* is kit/runtime/* in the repo
        if (req.startsWith('./kit/')) return load.call(this, path.join(KIT, req.slice(6)), parent, isMain);
        return load.call(this, req, parent, isMain);
    };
    const St = require(path.join(APP, 'mc_stats'));
    Module._load = load;
    const proc = fs.mkdtempSync(path.join(os.tmpdir(), 'stats-'));
    const put = (f, s) => { fs.mkdirSync(path.dirname(path.join(proc, f)), { recursive: true }); fs.writeFileSync(path.join(proc, f), s); };
    const stat = (busy, idle) => 'cpu  ' + busy + ' 0 0 ' + idle + ' 0 0 0 0 0 0\ncpu0 1 0 0 1\ncpu1 1 0 0 1\nintr 5\n';
    put('stat', stat(100, 900)); put('loadavg', '1.42 1.10 0.90 2/300 1234\n');
    put('meminfo', 'MemTotal:        3993600 kB\nMemFree:          100000 kB\nMemAvailable:     831488 kB\n');
    // two apps the platform counts (kit/appmem.js reads them the same way)
    put('10/status', 'Uid:\t1001\t1001\nVmRSS:\t  102400 kB\n'); put('10/cmdline', 'node\0/opt/oap/oap_1001/source/javascript/app.js\0');
    put('11/status', 'Uid:\t1002\t1002\nVmRSS:\t  51200 kB\n'); put('11/cmdline', 'node\0/opt/oap/oap_1002/source/javascript/app.js\0');
    let us = 0, t = 1000;
    const o = { proc, now: () => t, cpuUsage: () => ({ user: us, system: 0 }), memoryUsage: () => ({ rss: 64 * 1048576 }) };
    const state = {};
    St.line(state, o);
    put('stat', stat(100 + 230, 900 + 770));       // 23 % busy since the line before
    us = 1.55e6; t += 60000;                          // 1.55 s of the app's processor time in 60 s: 2.6 %
    const l = St.line(state, o);
    ok(l === 'cpu 23% (2 cores, load 1.42) app 2.6% rss 64MB, mem free 812 of 3900MB, apps 2 150MB', 'stats: the line (' + l + ')');
    ok(!/^(loop MAIN|display: \d)/.test(l) && l.length < 100, 'stats: short, and the QR log keeps it');
    ok(St.cpuTicks('cpu  1 2 3 4 5 6 7 8 0 0').busy === 1 + 2 + 3 + 6 + 7 + 8 && St.cpuTicks('nothing') === null, 'stats: busy ticks leave out idle and iowait');
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'stats-none-'));
    const none = St.line({}, { proc: empty, cpuUsage: () => { throw new Error('no'); } });
    ok(none === 'cpu ?', 'stats: nothing to read gives a short line and no error (' + none + ')');
    // once a minute, the first 15 s after the start, the log's info line; the stop clears both
    const logged = [], timers = [];
    const stop = St.stats({ info: (s) => logged.push(s) }, Object.assign({}, o, {
        setTimeout: (fn, ms) => { timers.push(['once', ms, fn]); return { unref() {} }; },
        setInterval: (fn, ms) => { timers.push(['every', ms, fn]); return { unref() {} }; } }));
    ok(logged.length === 0 && timers.length === 1 && timers[0][1] === St.FIRST_MS, 'stats: nothing logged at the start, the first line later');
    timers[0][2]();
    ok(logged.length === 1 && /^cpu /.test(logged[0]) && timers[1][0] === 'every' && timers[1][1] === St.EVERY_MS, 'stats: then once a minute');
    timers[1][2]();
    ok(logged.length === 2 && typeof stop === 'function', 'stats: each minute a line');
}

// ---- mc_sdkguard: BMW's SDK failing at the start (the car's units) and the end (pwfStatus), against a made-up SDK ----
(async () => {
    const EventEmitter = require('events');
    const G = require(path.join(APP, 'mc_sdkguard'));
    const lines = [], log = { info: (s) => lines.push(s) };
    // the SDK's shapes as its log names them: CurrentVehicleUnits with initVehicleDataProxy, an Attribute with unsubscribe
    class CurrentVehicleUnits {
        initVehicleDataProxy() { return Promise.reject(new Error('CurrentVehicleUnits::initVehicleDataProxy failed due to TypeError: Cannot read property \'subscribe\' of undefined')); }
    }
    class Attribute {
        constructor(ready) { this.ready = ready; }
        unsubscribe() { if (!this.ready) throw new Error('Attribute::unsubscribe() - Attribute or proxy not initialized'); return 'done'; }
    }
    class Other { unsubscribe() { throw new Error('not initialized'); } }
    const proc = new EventEmitter(), passed = [];
    proc.on('unhandledRejection', (e) => passed.push(String(e && e.message)));
    const found = G.guard(log, { modules: [{ CurrentVehicleUnits, Attribute, Other }, CurrentVehicleUnits], process: proc });
    ok(found.units === 1 && found.unsubscribe === 1, 'sdk guard: the units class and the Attribute class found once each');
    ok(await new CurrentVehicleUnits().initVehicleDataProxy() === undefined, 'sdk guard: the units failure caught where it starts');
    ok(lines.length === 1 && lines[0] === G.LINE && lines[0].length < 120, 'sdk guard: one short line in the log');
    proc.emit('unhandledRejection', new Error('CurrentVehicleUnits::initVehicleDataProxy failed due to TypeError'), null);
    proc.emit('unhandledRejection', new Error('VehicleDataImpl::init failed due to Failed to build proxy'), null);
    ok(passed.length === 0 && lines.length === 1, 'sdk guard: a vehicle-data rejection from any step is not passed on, and the line is said once');
    proc.emit('unhandledRejection', new Error('something of the app\'s own'), null);
    ok(passed.length === 1 && passed[0] === 'something of the app\'s own', 'sdk guard: every other rejection still goes on');
    ok(new Attribute(false).unsubscribe() === undefined && new Attribute(true).unsubscribe() === 'done', 'sdk guard: unsubscribe with no proxy is quiet, a real one still works');
    let threw = false;
    try { new Other().unsubscribe(); } catch (e) { threw = true; }
    ok(threw, 'sdk guard: only the SDK\'s Attribute is changed');
    const again = G.guard(log, { modules: [{ CurrentVehicleUnits, Attribute }], process: proc });
    ok(again.units === 0 && again.unsubscribe === 0, 'sdk guard: guarding twice changes nothing');
    ok(G.guard(undefined, { modules: [null, 5, 'x', { get bad() { throw new Error('x'); } }], process: new EventEmitter() }).units === 0, 'sdk guard: odd exports and no log do not throw');
    // a real process: Node gets true back, so a vehicle-data rejection is handled
    const p = Promise.reject(new Error('CurrentVehicleUnits::initVehicleDataProxy failed'));
    G.guard(log, { modules: [] });
    await new Promise((r) => setTimeout(r, 20));
    ok(!!p, 'sdk guard: a real unhandled vehicle-data rejection does not stop Node');
    console.log((fails ? 'FAILED ' : 'ok ') + (checks - fails) + '/' + checks + ' checks (mc_model, mc_units, mc_stats, mc_sdkguard)');
    process.exitCode = fails ? 1 : 0;
})();
