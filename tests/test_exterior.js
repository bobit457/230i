'use strict';
// The Exterior page's light sequencer, without an SDK, build or car: Ambient config's own lamps.js / strobe.js /
// presets.js (copied unchanged) run for real against a stand-in body controller (a BDC_G05, as Bo's car reports,
// SGBD index 0F2680), wired by mc_exterior.js:
//   - off (the default) makes no diagnostic link and sends nothing, not even a read;
//   - switched on, the body controller is looked for with reads only;
//   - a sequence plays only switched on, with someone in the car, the page on the screen and the car in P at a
//     standstill read live (fresh readings of the gear's Park and the raw speed 0); it stops when any of them goes;
//   - each flash is the body controller's own timed light function (2E D542 00 <light> <time, <= 150 ms>), and the end
//     sends every used light with time 0 and leaves the session (10 01); the ambient light's writes wait meanwhile.
//   node tests/test_exterior.js
const assert = require('assert');
const path = require('path');
const fs = require('fs');
const os = require('os');
const Module = require('module');

const ROOT = path.join(__dirname, '..');
const APP = path.join(ROOT, 'apps', 'm230i_cabin');
const KIT = path.join(ROOT, 'kit', 'runtime');

// ---- the stand-in body controller, behind the kit's Diag ----
const made = [];
class FakeDiag {
    constructor() { made.push(this); this.sent = []; this.available = true; FakeDiag.last = this; }
    init() { return Promise.resolve(this); }
    async physical(target, sid, data) {
        const b = [target, sid].concat(data);
        this.sent.push(b.map((x) => (x < 16 ? '0' : '') + x.toString(16).toUpperCase()).join(' '));
        await new Promise((r) => setTimeout(r, FakeDiag.delay || 2));
        if (FakeDiag.refuse && sid === 0x2E) return [0x7F, sid, FakeDiag.refuse];
        if (FakeDiag.lose && sid === 0x2E && (data[4] || data[5])) { FakeDiag.lose--; return null; }   // (1.1.11) a flash the link lost
        if (FakeDiag.lacks && sid === 0x2E && FakeDiag.lacks.indexOf(data[3]) >= 0 && (data[4] || data[5])) return [0x7F, sid, 0x31];
        if (target === 0x40 && sid === 0x22 && data[0] === 0xD5 && data[1] === 0x42) return [0x62, 0xD5, 0x42].concat(new Array(19).fill(0));  // 22 bytes: BDC_G05
        if (target === 0x40 && sid === 0x10) return [0x50, data[0]];
        if (target === 0x40 && sid === 0x2E && data[0] === 0xD5 && data[1] === 0x42) return [0x6E, 0xD5, 0x42];
        return [0x7F, sid, 0x31];
    }
}
const load = Module._load;
Module._load = function (req, parent, isMain) {
    if (req === './kit/diag') return { Diag: FakeDiag };
    if (req.startsWith('./kit/')) return load.call(this, path.join(KIT, req.slice(6)), parent, isMain);
    return load.call(this, req, parent, isMain);
};
const { exteriorLights, parkedNow, shortNote, FRESH_MS, G42, ALL, AT_START_MS } = require(path.join(APP, 'mc_exterior'));
const Presets = require(path.join(APP, 'presets'));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
async function t(name, fn) {
    try { await fn(); results.push('PASS  ' + name); } catch (e) { results.push('FAIL  ' + name + ' :: ' + (e && e.stack || e)); }
}

/** A car in P at a standstill, live, whose gear and speed can be changed; ctx, bg and the page. */
function rig(o) {
    o = o || {};
    const car = { gear: 'P', raw: 0, demo: false };
    const proxy = { getValue: async (field) => (field === 'statusCarSpeed2' ? { speedVehicleCentreOfGravity: car.raw }
        : field === 'DataPowerTrain2' ? { statusGearSelectionDrive: car.gear } : { statusActualStageDrive: car.gear }) };
    const sub = { sub: { available: true, proxy } };
    const Car = {
        subs: { 'de.bmw.infotainment.vehicle.Vehicle2': sub, 'de.bmw.infrastructure.VehicleInformation': sub },
        data: () => ({ demo: car.demo, speed: car.raw === 0 ? 0 : car.raw * 0.015625, stage: car.gear }),
        parkEvidence: () => null,
        onParkEvidence(fn) { this._parkListener = fn; },
    };
    const values = Object.assign({ extArm: 'off' }, o.settings || {});
    const logs = [];
    const ctx = {
        settings: { get: (k) => values[k], set: (k, v) => { values[k] = v; } },
        log: { info: (m) => logs.push(m), warn: (m) => logs.push('WARN ' + m), error: (m) => logs.push('ERR ' + m) },
        dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ext-')),
        signals: { watch: (iface, inst, handlers) => { ctx.watched = { iface, handlers }; return Promise.resolve({ shutdown() { ctx.unwatched = (ctx.unwatched || 0) + 1; } }); },
            loadConfig: () => ({ fields: { statusCarSpeed2: { getter: true }, DataPowerTrain2: { getter: true }, statusGearboxDrive: { getter: true } } }) },
        onPanic: (fn) => { ctx.panic = fn; },
    };
    const holds = [];
    const state = { away: false, shown: true };
    const bg = { away: () => state.away, engineOn: () => ({ lights: { hold: (k, on) => { holds.push([k, on]); return Promise.resolve(); } } }) };
    let tick = null;
    const x = exteriorLights(ctx, Car, bg, () => {}, { shown: () => state.shown, setInterval: (fn) => { tick = fn; return { unref() {} }; },
        atStartMs: o.atStartMs || 0, setTimeout: o.setTimeout });
    // the page's 250 ms check, by hand
    const check = async () => { tick(); await sleep(10); };
    return { x, car, Car, ctx, values, logs, holds, state, check };
}
const diag = () => FakeDiag.last;
const flashes = (d) => d.sent.filter((s) => /^40 2E D5 42 00 .. 00 (?!00)/.test(s));

(async () => {
    await t('parkedNow: live P and 0 only, fresh, never the demo', async () => {
        const n = 10000, r = (sp, pk, age) => ({ speed: { value: sp, at: n - (age || 0) }, park: { value: pk, at: n - (age || 0) } });
        assert.strictEqual(parkedNow({ demo: false, speed: 0, stage: 'P' }, r(0, 'P'), n).ok, true);
        assert.strictEqual(parkedNow({ demo: true, speed: 0, stage: 'P' }, r(0, 'P'), n).ok, false);
        assert.strictEqual(parkedNow({ demo: false, speed: 0, stage: 'P' }, r(0, 'P', FRESH_MS + 1), n).ok, false);
        assert.strictEqual(parkedNow({ demo: false, speed: 0, stage: 'P' }, r(0, null), n).why, 'Put the car in P first');
        assert.strictEqual(parkedNow({ demo: false, speed: 2, stage: 'P' }, r(0, 'P'), n).ok, false);
        assert.strictEqual(parkedNow({ demo: false, speed: 0, stage: 'P' }, r(null, 'P'), n).why, 'Only with the car standing still');
        assert.strictEqual(parkedNow({ demo: false, speed: 0, stage: 'D' }, r(0, 'P'), n).ok, false);
        assert.strictEqual(parkedNow({ demo: false, speed: 0, stage: 'P' }, { speed: null, park: null }, n).ok, false);
    });

    await t('off (the default): no diagnostic link, nothing sent, Play does nothing', async () => {
        made.length = 0;
        const g = rig();
        await g.check();
        await g.x.play();
        await sleep(20);
        assert.strictEqual(made.length, 0);
        assert.strictEqual(g.x.lamps, null);
        assert.strictEqual(g.x.gate(), 'Switched off: nothing is sent to the car');
        assert.strictEqual(g.x.view().state, 'off');
    });

    await t('switched on: one link, the body controller looked for with reads only', async () => {
        made.length = 0;
        const g = rig();
        await g.x.setArmed(true);
        assert.strictEqual(made.length, 1);
        assert.strictEqual(g.values.extArm, 'on');
        assert.strictEqual(g.x.lamps.kind, 'fn');
        assert.ok(diag().sent.length > 0 && diag().sent.every((s) => / 22 /.test(' ' + s.slice(3, 6) + ' ')), 'reads only: ' + diag().sent.join(' | '));
        assert.strictEqual(g.x.view().state, 'ready');
    });

    await t('parked, the page open: a sequence plays the body controller\'s timed light functions, then gives them back', async () => {
        const g = rig({ settings: { extArm: 'on' } });
        await sleep(30);
        await g.check();
        assert.strictEqual(g.x.gate(), null);
        const p = g.x.play();
        await sleep(700);
        g.x.stop();
        await p;
        const d = diag(), f = flashes(d);
        assert.ok(d.sent.indexOf('40 10 03') >= 0, 'extended session');
        assert.ok(f.length >= 2, 'flashes: ' + f.length);
        // the first sequence's first beat: parking left, then right; the first lit longer by the link's request time,
        // so both go dark together (the last 150 ms lit together)
        assert.ok(/^40 2E D5 42 00 10 00 ..$/.test(f[0]) && /^40 2E D5 42 00 11 00 0F$/.test(f[1]), f.slice(0, 2).join(' | '));
        assert.ok(parseInt(f[0].slice(-2), 16) > 15, 'the first light lit longer: ' + f[0]);
        f.forEach((s) => assert.ok(parseInt(s.slice(-2), 16) <= 60, 'at most 600 ms: ' + s));
        // the end: every light used, time 0, then the default session
        const end = d.sent.slice(d.sent.lastIndexOf('40 10 03'));
        assert.strictEqual(end[end.length - 1], '40 10 01');
        assert.ok(end.some((s) => s === '40 2E D5 42 00 10 00 00') && end.some((s) => s === '40 2E D5 42 00 11 00 00'), 'time 0 for the used lights');
        assert.deepStrictEqual(g.holds, [['exterior', true], ['exterior', false]]);
        assert.strictEqual(g.x.lamps.running, null);
    });

    await t('out of P: the sequence stops at the next check, nothing more flashes', async () => {
        const g = rig({ settings: { extArm: 'on' } });
        await sleep(30);
        await g.check();
        // past the rest a run leaves (strobe.js: at least 10 s; a new rig has none)
        const p = g.x.play();
        await sleep(400);
        g.car.gear = 'D';
        await g.check();
        const n = flashes(diag()).length;
        await sleep(600);
        await p;
        assert.ok(flashes(diag()).length <= n + 1, 'at most the flash under way');
        assert.strictEqual(g.x.lamps.running, null);
        assert.strictEqual(g.x.gate(), 'Put the car in P first');
        assert.strictEqual(diag().sent[diag().sent.length - 1], '40 10 01');
    });

    await t('rolling: the speed not 0 blocks and stops it', async () => {
        const g = rig({ settings: { extArm: 'on' } });
        await sleep(30);
        g.car.raw = 200;
        await g.check();
        assert.strictEqual(g.x.gate(), 'Only with the car standing still');
        await g.x.play();
        assert.strictEqual(flashes(diag()).length, 0);
    });

    await t('the page off the screen, nobody in the car, Stop all, switched off: each stops a sequence', async () => {
        for (const how of ['page', 'away', 'panic', 'off']) {
            const g = rig({ settings: { extArm: 'on' } });
            await sleep(30);
            await g.check();
            const p = g.x.play();
            await sleep(300);
            if (how === 'page') g.state.shown = false;
            if (how === 'away') g.state.away = true;
            if (how === 'panic') g.ctx.panic(true);
            if (how === 'off') await g.x.setArmed(false);
            const n = flashes(diag()).length;
            await sleep(700);
            await p;
            assert.ok(flashes(diag()).length <= n + 1, how + ': at most the flash under way');
            assert.strictEqual(g.x.lamps.running, null, how);
            assert.ok(g.x.gate(), how + ': the gate says no');
            assert.strictEqual(diag().sent[diag().sent.length - 1], '40 10 01', how + ': handed back');
        }
    });

    await t('no live reading (stale): blocked, never taken as parked', async () => {
        const g = rig({ settings: { extArm: 'on' } });
        await sleep(30);
        await g.check();
        await sleep(FRESH_MS + 100);
        assert.strictEqual(g.x.gate(), 'Reading the gear and speed...');
    });

    await t('a refusal ends the run and is said in a short line', async () => {
        const g = rig({ settings: { extArm: 'on' } });
        await sleep(30);
        await g.check();
        FakeDiag.refuse = 0x22;
        await g.x.play();
        FakeDiag.refuse = null;
        assert.strictEqual(g.x.lamps.running, null);
        assert.ok(/refused/.test(g.x.view().note), g.x.view().note);
        assert.strictEqual(diag().sent[diag().sent.length - 1], '40 10 01');
    });

    await t('the grid, the sequences and the beat length: edited and kept in the data folder', async () => {
        const g = rig();
        const had = g.x.view().preset.beats[3].indexOf('brake') >= 0;
        g.x.toggle(3, 'brake');
        g.x.beatLen();
        g.x.pick(4); g.x.effect();
        const saved = Presets.load(path.join(g.ctx.dataDir, 'exterior_presets.json'));
        assert.strictEqual(saved[0].beats[3].indexOf('brake') >= 0, !had);
        assert.strictEqual(saved[0].name, 'Mine 1');
        assert.strictEqual(saved[0].beatMs, 300);
        assert.strictEqual(saved[4].name, Presets.EFFECTS[0][1]);
        assert.ok(saved[4].beats.every((b) => b.every((fn) => G42.indexOf(fn) >= 0)), 'an effect keeps to the G42\'s lights');
        assert.strictEqual(made.filter((d) => d === FakeDiag.last).length >= 0, true);
    });

    await t('your own sequence: Clear empties a slot, the taps make it, and it plays as tapped', async () => {
        const g = rig({ settings: { extArm: 'on' } });
        await sleep(30);
        g.x.pick(2); g.x.clear();
        assert.ok(g.x.view().preset.beats.every((b) => !b.length));
        assert.strictEqual(g.x.view().preset.name, 'Mine 3');
        g.x.toggle(0, 'high'); g.x.toggle(1, 'brake'); g.x.toggle(1, 'reverse');
        await g.check();
        const p = g.x.play();
        await sleep(650);
        g.x.stop();
        await p;
        const f = flashes(diag());
        assert.strictEqual(f[0], '40 2E D5 42 00 05 00 0F', 'beat 1: high beam alone, 150 ms');
        assert.ok(/^40 2E D5 42 00 0C 00 ..$/.test(f[1]) && f[2] === '40 2E D5 42 00 0F 00 0F', 'beat 2: brake and reverse: ' + f.slice(1, 3).join(' | '));
        assert.ok(f.every((x) => / 00 (05|0C|0F) 00 ..$/.test(x)), 'only the tapped lights');
        const saved = Presets.load(path.join(g.ctx.dataDir, 'exterior_presets.json'));
        assert.strictEqual(saved[2].name, 'Mine 3');
        assert.deepStrictEqual(saved[2].beats.slice(0, 3), [['high'], ['brake', 'reverse'], []]);
    });

    await t('Check my lights: off or not parked, nothing; parked, each of the 11 flashed once, the ones the car takes kept', async () => {
        const g0 = rig();
        await g0.x.checkLights();
        assert.strictEqual(made.length >= 0 && g0.x.lamps, null, 'off: no lamps');
        const g = rig({ settings: { extArm: 'on' } });
        await sleep(30);
        g.car.gear = 'D'; await g.check();
        await g.x.checkLights();
        assert.strictEqual(flashes(diag()).length, 0, 'not in P: nothing flashed');
        g.car.gear = 'P'; await g.check();
        assert.deepStrictEqual(g.x.view().rows.map((r) => r[0]), G42, 'before the check: the G42\'s lights');
        FakeDiag.lacks = [0x08, 0x0E];           // no front fog, no rear fog (a US car)
        const p = g.x.checkLights();
        await sleep(100);
        assert.ok(g.x.view().checking && /^Checking: High beam/.test(g.x.view().note), 'the page says which light: ' + g.x.view().note);
        // the gate is asked before every flash: keep the readings fresh as the page does
        const keep = setInterval(() => g.check(), 250);
        await p;
        clearInterval(keep);
        FakeDiag.lacks = null;
        const f = flashes(diag());
        assert.strictEqual(f.length, 11, 'each light once: ' + f.length);
        assert.ok(f.every((x) => / 00 0F$/.test(x)), 'each for 150 ms');
        const v = g.x.view();
        assert.deepStrictEqual(v.rows.map((r) => r[0]), ALL.map((l) => l[0]).filter((n) => n !== 'fog' && n !== 'rearFog'));
        assert.strictEqual(v.learned, true);
        assert.ok(/takes 9 of 11/.test(v.note), v.note);
        assert.strictEqual(diag().sent[diag().sent.length - 1], '40 10 01');
        const kept = JSON.parse(fs.readFileSync(path.join(g.ctx.dataDir, 'exterior_lights.json'), 'utf8'));
        assert.strictEqual(kept.took.length, 9);
        assert.ok(kept.refused.fog && kept.refused.rearFog);
    });

    await t('Check my lights stops when the car leaves P, keeps nothing', async () => {
        const g = rig({ settings: { extArm: 'on' } });
        await sleep(30);
        await g.check();
        const p = g.x.checkLights();
        await sleep(900);
        g.car.gear = 'D'; await g.check();
        await p;
        assert.ok(flashes(diag()).length < 11);
        assert.strictEqual(g.x.view().learned, false);
        assert.ok(/Check stopped/.test(g.x.lamps.note), g.x.lamps.note);
        assert.strictEqual(diag().sent[diag().sent.length - 1], '40 10 01');
    });

    await t('a light this car doesn\'t take is never sent in a sequence', async () => {
        const g = rig({ settings: { extArm: 'on' } });
        await sleep(30);
        g.x.toggle(0, 'fog'); g.x.toggle(0, 'rearFog');      // in the saved grid, but not a G42 light before the check
        await g.check();
        const p = g.x.play();
        await sleep(400);
        g.x.stop();
        await p;
        assert.ok(flashes(diag()).length > 0 && flashes(diag()).every((x) => !/ 00 (08|0E) 00 /.test(x)));
    });

    await t('Double flash: left ring + left turn signals twice, then the right, round and round', async () => {
        const g = rig({ settings: { extArm: 'on' } });
        await sleep(30);
        g.x.pick(1);
        assert.strictEqual(g.x.view().preset.name, 'Double flash');
        await g.check();
        const p = g.x.play();
        const keep = setInterval(() => g.check(), 250);
        await sleep(1700);
        clearInterval(keep);
        g.x.stop();
        await p;
        const f = flashes(diag()).map((x) => x.slice(15, 17));
        // parking left 10, turn left 06 (x2), then parking right 11, turn right 07 (x2)
        assert.deepStrictEqual(f.slice(0, 8), ['10', '06', '10', '06', '11', '07', '11', '07'], f.join(' '));
    });

    // the flasher as the car sends it: a quick pull is on then off
    const pull = async (g, ms) => { const h = g.ctx.watched.handlers.statusLightStatus; h({ statusMainBeam_headlightFlasher: 'EIN' }); await sleep(ms || 120); h({ statusMainBeam_headlightFlasher: 'AUS' }); await sleep(150); };
    await t('stalk start: off by default, no flasher read; switched on, 3 quick pulls in P play the picked sequence without the page', async () => {
        const g = rig({ settings: { extArm: 'on' } });
        await sleep(30);
        assert.ok(!g.ctx.watched, 'off: the flasher is not read');
        g.x.setStalk(true);
        await sleep(5);
        assert.strictEqual(g.ctx.watched.iface, 'de.bmw.infotainment.vehicle.Vehicle2');
        g.x.pick(1);                       // Double flash
        g.state.shown = false;             // another page on the screen
        g.ctx.watched.handlers.statusLightStatus({ statusMainBeam_headlightFlasher: 'AUS' });
        await sleep(1100);                 // the flasher off a while first (lever.js: ARM_MS)
        await pull(g); await pull(g);
        assert.strictEqual(flashes(diag()).length, 0, 'two pulls of three: nothing');
        await pull(g);
        await sleep(200);
        assert.strictEqual(g.x.lamps.running, 'sequence', 'started by the stalk');
        const f = flashes(diag()).map((x) => x.slice(15, 17));
        assert.deepStrictEqual(f.slice(0, 2), ['10', '06']);
        g.x.stop();
        await sleep(300);
    });

    await t('stalk: pulls while not in P or rolling start nothing; the flasher held 2 s stops a run', async () => {
        const g = rig({ settings: { extArm: 'on', extLever: true, extLeverPulls: '2' } });
        await sleep(30);
        g.ctx.watched.handlers.statusLightStatus({ statusMainBeam_headlightFlasher: 'AUS' });
        g.car.gear = 'D'; g.car.raw = 900;
        await sleep(1100);
        await pull(g); await pull(g);
        await sleep(100);
        assert.strictEqual(flashes(diag()).length, 0, 'driving: nothing');
        assert.ok(g.logs.some((l) => /not started/.test(l)), 'the log says why');
        g.car.gear = 'P'; g.car.raw = 0;
        await sleep(2100);                 // the cool-down after a set, then off long enough
        await pull(g); await pull(g);
        await sleep(200);
        assert.strictEqual(g.x.lamps.running, 'sequence', 'parked: twice starts it');
        const h = g.ctx.watched.handlers.statusLightStatus;
        h({ statusMainBeam_headlightFlasher: 'EIN' });
        const keep = setInterval(() => { h({ statusMainBeam_headlightFlasher: 'EIN' }); g.check(); }, 100);
        await sleep(2400);
        clearInterval(keep);
        h({ statusMainBeam_headlightFlasher: 'AUS' });
        await sleep(300);
        assert.strictEqual(g.x.lamps.running, null, 'held: stopped');
        assert.strictEqual(diag().sent[diag().sent.length - 1], '40 10 01');
    });

    await t('stalk: switched off, or the sequencer switched off, stops reading the flasher', async () => {
        const g = rig({ settings: { extArm: 'on', extLever: true } });
        await sleep(10);
        assert.ok(g.ctx.watched);
        g.x.setStalk(false);
        await sleep(5);
        assert.strictEqual(g.ctx.unwatched, 1);
    });

    await t('unison: a beat\'s lights go dark together, whatever the link takes', async () => {
        const { unisonTicks } = require(path.join(APP, 'mc_exterior'));
        assert.strictEqual(unisonTicks(0, 200), 15);
        assert.strictEqual(unisonTicks(1, 200), 35);          // lit 350 ms: 200 ms until the next is on, then 150 together
        assert.strictEqual(unisonTicks(2, 200), 55);
        assert.strictEqual(unisonTicks(5, 400), 60);          // never more than 600 ms
        // a slow link (250 ms a request): the Double flash's ring is lit longer, learned as it plays
        FakeDiag.delay = 250;
        const g = rig({ settings: { extArm: 'on' } });
        await sleep(1500);
        assert.strictEqual(g.x.lamps.kind, 'fn');
        g.x.pick(1);
        await g.check();
        const keep = setInterval(() => g.check(), 250);
        const p = g.x.play();
        await sleep(3500);
        clearInterval(keep);
        g.x.stop();
        await p;
        FakeDiag.delay = 0;
        const f = flashes(diag());
        const rings = f.filter((x) => / 00 1[01] 00 /.test(x)).map((x) => parseInt(x.slice(-2), 16)), turns = f.filter((x) => / 00 0[67] 00 /.test(x));
        assert.ok(turns.every((x) => / 00 0F$/.test(x)), 'each turn signal 150 ms, the last of its beat');
        assert.ok(rings[rings.length - 1] >= 36 && rings[rings.length - 1] <= 42, 'the ring lit ~400 ms on a 250 ms link: ' + rings.join(','));
    });

    await t('shortNote: every line fits the page', async () => {
        ['Sequence: the body controller refused the diagnostic session', 'Sequence stopped: refused (NRC 22)',
            'Sequence not started: the lights rest 12 s more', 'Sequence done (30 s at most)', 'x'.repeat(80)]
            .forEach((s) => assert.ok(shortNote(s).length <= 48, shortNote(s)));
    });

    await t('1.1.8: switched on when the app starts: the body controller looked for 25 s on, not at once', async () => {
        made.length = 0;
        const waits = [];
        const g = rig({ settings: { extArm: 'on' }, atStartMs: AT_START_MS, setTimeout: (f, ms) => { waits.push([f, ms]); return waits.length; } });
        await sleep(20);
        assert.strictEqual(made.length, 0, 'no link yet');
        assert.deepStrictEqual(waits.map((w) => w[1]), [25000]);
        waits[0][0](); await sleep(40);
        assert.strictEqual(made.length, 1);
        assert.ok(g.x.lamps && g.x.lamps.kind, 'found after the wait');
    });
    await t('1.1.8: Play during the start\'s wait looks for the body controller at once', async () => {
        made.length = 0;
        const waits = [];
        const g = rig({ settings: { extArm: 'on' }, atStartMs: AT_START_MS, setTimeout: (f, ms) => { waits.push([f, ms]); return waits.length; } });
        await g.x.play(); await sleep(40);
        assert.strictEqual(made.length, 1);
        waits[0][0](); await sleep(20);
        assert.strictEqual(made.length, 1, 'the wait\'s end starts nothing twice');
    });

    await t('1.1.11: a flash the link lost is asked once more; the run goes on, and the log has each stage', async () => {
        const g = rig({ settings: { extArm: 'on' } });
        await sleep(30);
        await g.check();
        g.x.pick(1);                                  // Double flash: parkL + indL, then parkR + indR
        FakeDiag.lose = 1;
        const d = diag(), n0 = flashes(d).length;
        const p = g.x.play();
        await sleep(120);
        g.x.stop();
        await p;
        FakeDiag.lose = 0;
        const L = g.logs.join('\n');
        assert.ok(flashes(d).length - n0 >= 3, 'flashes sent: ' + (flashes(d).length - n0));
        assert.ok(/exterior: sequence "Double flash", 16 beats of 200 ms, lights parkL indL parkR indR, body controller at 40/.test(L), L);
        assert.ok(/exterior: session 10 03 -> 50 03, \d+ ms/.test(L), 'the session in the log');
        assert.ok(/exterior: beat 1 at \+\d+ ms: parkL ok \d+ ms \(\d+ ms lit\), indL ok/.test(L), 'the first beat in full: ' + L);
        assert.ok(/exterior: run [\d.]+ s, \d+ beats \(200 ms each: .*\), \d+ requests .*, 1 asked again; parkL \d+ ok/.test(L), 'the run\'s summary: ' + L);
        assert.ok(!/Sequence stopped: refused \(no answer\)/.test(L), 'not stopped by the lost flash');
    });
    await t('1.1.11: a Play that plays nothing says why in the log', async () => {
        const g = rig({ settings: { extArm: 'on' } });
        await sleep(30);
        g.car.gear = 'D';
        await g.check();
        await g.x.play();
        assert.ok(g.logs.some((l) => /exterior: Play: nothing played: Put the car in P first/.test(l)), g.logs.join(' | '));
    });
    await t('1.1.11: Check my lights logs each light\'s answer', async () => {
        const g = rig({ settings: { extArm: 'on' } });
        await sleep(30);
        await g.check();
        FakeDiag.lacks = [0x03];
        const p = g.x.checkLights();
        await sleep(30);
        g.x.stop();
        await p;
        FakeDiag.lacks = null;
        assert.ok(g.logs.some((l) => /exterior: Check my lights, body controller at 40/.test(l)) && g.logs.some((l) => /exterior: check 1 of 11: high (took it|NRC 31), \d+ ms/.test(l)), g.logs.join(' | '));
    });
    results.forEach((r) => console.log(r));
    const bad = results.filter((r) => /^FAIL/.test(r)).length;
    console.log((bad ? 'FAILED ' : 'ok ') + (results.length - bad) + '/' + results.length + ' checks (exterior lights)');
    process.exit(bad ? 1 : 0);
})();
