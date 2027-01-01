'use strict';

// The Exhaust page's flap, without an SDK, build or car:
//   auto.js, controller  Engine Config's own tests (idrive7-apps kit/tools/test_live_adjustments_exhaust.js, the
//                        auto, controller and MHD parts), run against the copies in this app's folder;
//   mc_exhaust.js        the wiring: Disarmed sends nothing and opens no link, the page arms it, Disarm hands the
//                        flap back first, Stop all hands it back and holds every other command.
//   node tests/test_exhaust.js

const assert = require('assert');
const path = require('path');
const Module = require('module');

const ROOT = path.join(__dirname, '..');
const APP = path.join(ROOT, 'apps', 'm230i_cabin');
const KIT = path.join(ROOT, 'kit', 'runtime');
const load = Module._load;
Module._load = function (req, parent, isMain) {                 // the app's ./kit/* is kit/runtime/* in the repo
    if (req.startsWith('./kit/')) return load.call(this, path.join(KIT, req.slice(6)), parent, isMain);
    return load.call(this, req, parent, isMain);
};

const { AutoFlap, flapFor, modeName } = require(path.join(APP, 'auto'));
const { Controller } = require(path.join(APP, 'controller'));
const { exhaust, flapNow } = require(path.join(APP, 'mc_exhaust'));
const { READBACK_MS } = require(path.join(APP, 'mc_exhaust'));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const quiet = { info() {}, warn() {}, error() {} };
const results = [];
async function t(name, fn) {
    try { await fn(); results.push('PASS  ' + name); } catch (e) { results.push('FAIL  ' + name + ' :: ' + (e && e.message)); }
}

/* ------------------------------------------------------------------------------------------------ auto.js -- */

function auto(set, armed) {
    const sent = [], s = Object.assign({ driveLink: 'on', hold: 'on', closeLimit: '4000' }, set || {});
    const ctl = { armedSetting: armed !== false, async setMode(m) { sent.push(m); await sleep(5); return {}; } };
    const eng = { rpm: 900, ign: false };
    const a = new AutoFlap({ controller: ctl, get: (k) => s[k], set: (k, v) => { s[k] = v; }, rpm: () => eng.rpm, ignitionOn: () => eng.ign, log: quiet, holdMs: 60 });
    return { a, sent, s, eng };
}

async function autoTests() {
    await t('mode map: names and numbers', async () => {
        assert.deepStrictEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 0, 61].map(flapFor),
            ['OPEN', 'OPEN', 'OPEN', 'OEM', 'OEM', 'OEM', 'CLOSED', 'CLOSED', 'CLOSED', 'OEM', null, null]);
        assert.deepStrictEqual(['SPORT_DYNAMIC', 'SPORT_EXPERT', 'ECO_PRO_EFFICIENT', 'COMFORT'].map(flapFor), ['OPEN', 'OPEN', 'CLOSED', 'OEM']);
    });
    await t('mode map: the plug-in hybrids\' modes (issue #160)', async () => {
        assert.deepStrictEqual([15, 16, 23, 28, 17, 19, 18, 20, 21, 22].map(flapFor),
            ['OPEN', 'OPEN', 'OPEN', 'OPEN', 'OEM', 'OEM', 'CLOSED', 'CLOSED', 'CLOSED', null]);
        assert.deepStrictEqual(['PHEV_SPORT_STANDARD', 'PHEV_SPORT_PLUS', 'BOOST', 'PHEV_HYBRID_STANDARD', 'PHEV_HYBRID_COMFORT',
            'PHEV_HYBRID_ECO', 'PHEV_ELECTRIC_STANDARD', 'PHEV_ELECTRIC_INDIVIDUAL'].map(flapFor),
            ['OPEN', 'OPEN', 'OPEN', 'OEM', 'OEM', 'CLOSED', 'CLOSED', 'CLOSED']);
        assert.deepStrictEqual(['PHEV_HYBRID_STANDARD', 17, 'PHEV_ELECTRIC_STANDARD'].map(modeName), ['Hybrid', 'Hybrid', 'Electric']);
    });
    await t('PHEV: Sport -> Open, Hybrid -> OEM, Hybrid Eco -> Close (issue #160)', async () => {
        const x = auto({ hold: 'off' }); await x.a.driveMode('PHEV_SPORT_STANDARD'); await x.a.driveMode('PHEV_HYBRID_STANDARD');
        assert.strictEqual(x.a.note().text, 'Hybrid');
        await x.a.driveMode('PHEV_HYBRID_ECO');
        assert.deepStrictEqual(x.sent, ['OPEN', 'OEM', 'CLOSED']);
    });
    await t('Sport -> Open, Comfort -> OEM, Eco Pro -> Close', async () => {
        const x = auto({ hold: 'off' }); await x.a.driveMode(1); await x.a.driveMode(4); await x.a.driveMode(7);
        assert.deepStrictEqual(x.sent, ['OPEN', 'OEM', 'CLOSED']);
    });
    await t('hold every 5 s on "fast" (#342), 15 s on "on"', async () => {
        const f = auto({ hold: 'fast', driveLink: 'off' });
        assert.strictEqual(f.a.holdMs, 5000);
        await f.a.press('OPEN');
        assert(f.a.nextAt - Date.now() > 4800 && f.a.nextAt - Date.now() <= 5000, 'next resend in ' + (f.a.nextAt - Date.now()) + ' ms');
        f.a._stop();
        const n = new AutoFlap({ controller: { armedSetting: true, async setMode() { return {}; } }, get: (k) => ({ hold: 'on' })[k], log: quiet });
        assert.strictEqual(n.holdMs, 15000);
    });
    await t('Open after every start (#364): once per start, ignition on, the engine unit found', async () => {
        const mk = (set, armed) => { const x = auto(Object.assign({ driveLink: 'off', openAtStart: 'on' }, set), armed); x.eng.rpm = null; x.ctl = x.a.c; x.ctl.real = false; x.eng.off = true;
            x.a.ignitionOff = () => x.eng.off; x.on = () => { x.eng.off = false; x.eng.ign = true; }; x.stop = () => { x.eng.off = true; x.eng.ign = false; }; return x; };
        const x = mk();
        await x.a.tick(); x.eng.off = false; await x.a.tick();
        assert.deepStrictEqual(x.sent, [], 'ignition off or not known: nothing');
        x.on(); await x.a.tick(); assert.deepStrictEqual(x.sent, [], 'the engine unit not found yet: nothing');
        x.ctl.real = true; await x.a.tick(); await x.a.tick();
        assert.deepStrictEqual(x.sent, ['OPEN'], 'once');
        await sleep(90); assert.ok(x.sent.length >= 2 && x.sent.every((m) => m === 'OPEN'), 'held');
        await x.a.press('OEM'); await x.a.tick(); const n = x.sent.length;
        x.eng.ign = false; await x.a.tick(); x.eng.ign = true; await x.a.tick();
        assert.ok(x.sent.length === n && x.sent[n - 1] === 'OEM', 'OEM pressed: stays, also when the state is unknown for a moment');
        x.stop(); await x.a.tick(); x.on(); await x.a.tick();
        assert.strictEqual(x.sent[x.sent.length - 1], 'OPEN', 'the next start: open again');
        x.a._stop();
        for (const [set, armed, why] of [[{ openAtStart: 'off' }, true, 'off'], [{}, false, 'disarmed'], [{ hold: 'off' }, true, 'hold off'], [{ driveLink: 'on' }, true, 'Drive mode']]) {
            const y = mk(set, armed); y.ctl.real = true; y.on(); await y.a.tick(); assert.deepStrictEqual(y.sent, [], why);
        }
        const m = mk(); m.ctl.real = true; m.ctl.mhdFlap = true; m.on(); await m.a.tick(); assert.deepStrictEqual(m.sent, [], 'MHD keeps its own');
        const p = mk(); p.ctl.real = true; p.a.ready = () => false; p.on(); await p.a.tick(); assert.deepStrictEqual(p.sent, [], 'Stop all');
        p.a.ready = () => true; await p.a.tick(); assert.deepStrictEqual(p.sent, ['OPEN'], 'after it'); p.a._stop();
    });
    await t('the steering wheel shortcut (#342): Open, then back to what was chosen', async () => {
        const x = auto({ hold: 'off', driveLink: 'off' });
        await x.a.press('CLOSED'); await x.a.toggle();
        assert.strictEqual(x.a.desired, 'OPEN');
        await x.a.toggle();
        assert.strictEqual(x.a.desired, 'CLOSED');
        const d = auto({ hold: 'off' }); await d.a.driveMode(7);
        await d.a.toggle();
        assert(d.a.desired === 'OPEN' && d.s.driveLink === 'off', 'open, Drive mode left');
        await d.a.toggle();
        assert(d.s.driveLink === 'on' && d.a.desired === 'CLOSED', 'back to Drive mode (Eco Pro: Close)');
        const o = auto({ hold: 'off', driveLink: 'off' }); await o.a.press('OPEN'); await o.a.toggle();
        assert.strictEqual(o.a.desired, 'OEM', 'open already: back to OEM');
        assert.deepStrictEqual(x.sent, ['CLOSED', 'OPEN', 'CLOSED']);
    });
    await t('same driving mode again sends nothing', async () => {
        const x = auto({ hold: 'off' }); await x.a.driveMode(1); await x.a.driveMode(1); assert.deepStrictEqual(x.sent, ['OPEN']);
    });
    await t('Drive mode off: the driving mode is ignored', async () => {
        const x = auto({ driveLink: 'off' }); await x.a.driveMode(1); await x.a.driveMode(7); assert.deepStrictEqual(x.sent, []);
    });
    await t('Open / Close / OEM: stop following the driving mode', async () => {
        const x = auto({ hold: 'off' }); await x.a.driveMode(1); await x.a.press('CLOSED');
        assert.strictEqual(x.s.driveLink, 'off'); assert.strictEqual(x.a.selected(), 'CLOSED');
        await x.a.driveMode(4); await x.a.driveMode(1); assert.deepStrictEqual(x.sent, ['OPEN', 'CLOSED']);
    });
    await t('Drive mode: follows the current and every next driving mode', async () => {
        const x = auto({ driveLink: 'off', hold: 'off' }); await x.a.driveMode(7); assert.deepStrictEqual(x.sent, []);
        await x.a.press('DRIVE'); assert.strictEqual(x.s.driveLink, 'on'); assert.strictEqual(x.a.selected(), 'DRIVE');
        await x.a.driveMode(1); await x.a.driveMode(4); assert.deepStrictEqual(x.sent, ['CLOSED', 'OPEN', 'OEM']);
    });
    await t('Drive mode before any driving mode arrived: OEM, then follows', async () => {
        const x = auto({ driveLink: 'off', hold: 'off' }); await x.a.press('DRIVE'); await x.a.driveMode(2);
        assert.deepStrictEqual(x.sent, ['OEM', 'OPEN']); assert.ok(/Sport\+/.test(x.a.note().text));
    });
    await t('the setting set by the button does not send twice', async () => {
        const x = auto({ driveLink: 'off', hold: 'off' }); await x.a.driveMode(1); await x.a.press('DRIVE'); await x.a.settingsChanged('driveLink');
        assert.deepStrictEqual(x.sent, ['OPEN']);
    });
    await t('Eco Pro from Drive mode: the rpm guard pauses Close too', async () => {
        const x = auto({ hold: 'off' }); await x.a.driveMode(8); x.eng.rpm = 4400; await x.a.tick(); assert.deepStrictEqual(x.sent, ['CLOSED', 'OEM']);
    });
    await t('OEM (pressed or Comfort): the rpm guard does nothing', async () => {
        const x = auto({ hold: 'off' }); await x.a.press('OEM'); x.eng.rpm = 6000; await x.a.tick(); assert.deepStrictEqual(x.sent, ['OEM']);
    });
    await t('Drive mode line: the driving mode name only', async () => {
        const x = auto({ driveLink: 'off', hold: 'off' }); await x.a.press('DRIVE'); assert.strictEqual(x.a.note().text, 'Waiting for the driving mode');
        const names = [];
        for (const m of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 'SPORT_DYNAMIC', 'ECO_PRO_EFFICIENT']) { await x.a.driveMode(m); names.push(x.a.note().text); }
        assert.deepStrictEqual(names, ['Sport', 'Sport+', 'Sport Individual', 'Comfort', 'Comfort+', 'Comfort Individual', 'Eco Pro', 'Eco Pro+',
            'Eco Pro Individual', 'Adaptive', 'Sport', 'Eco Pro']);
    });
    await t('"holding": not under Drive mode, shown for a held Open', async () => {
        const x = auto({ driveLink: 'off' }); await x.a.press('DRIVE'); await x.a.driveMode(1); assert.strictEqual(x.a.note().text, 'Sport');
        await x.a.press('OPEN'); assert.strictEqual(x.a.note().text, 'holding'); await x.a.press('OEM');
    });
    await t('hold: Open repeated, OEM stops it', async () => {
        const x = auto(); await x.a.driveMode(1); await sleep(220); const n = x.sent.length; assert.ok(n >= 3, 'repeats ' + n);
        await x.a.driveMode(4); const m = x.sent.length; await sleep(200); assert.strictEqual(x.sent.length, m); assert.strictEqual(x.sent[m - 1], 'OEM');
    });
    await t('hold: nothing re-sent with the engine and ignition off, held with the engine running or the ignition on', async () => {
        const x = auto(); await x.a.press('OPEN'); x.eng.rpm = null; const n = x.sent.length; await sleep(220);
        assert.strictEqual(x.sent.length, n, 'no rpm: no repeats');
        x.eng.rpm = 0; await sleep(150); assert.strictEqual(x.sent.length, n, 'engine stopped: no repeats');
        x.eng.ign = true; await sleep(150); const k = x.sent.length;
        assert.ok(k > n && x.sent[k - 1] === 'OPEN', 'ignition on, standing (diagnosis): held');
        x.eng.ign = false; await sleep(150); const j = x.sent.length; await sleep(150); assert.strictEqual(x.sent.length, j, 'ignition off again: no repeats');
        x.eng.rpm = 850; await sleep(150); assert.ok(x.sent.length > j && x.sent[x.sent.length - 1] === 'OPEN', 'running again: held again');
        await x.a.press('OEM');
    });
    await t('Disarmed: no hold repeats', async () => {
        const x = auto({}, false); await x.a.press('OPEN'); await sleep(200); assert.deepStrictEqual(x.sent, ['OPEN']);
    });
    await t('rpm guard: Close paused above 4,000, resumed below 3,500', async () => {
        const x = auto({ hold: 'off' }); await x.a.driveMode(7); x.eng.rpm = 4300; await x.a.tick();
        assert.deepStrictEqual(x.sent, ['CLOSED', 'OEM']); assert.ok(x.a.note().warn);
        x.eng.rpm = 3800; await x.a.tick(); assert.strictEqual(x.sent.length, 2, 'no flapping inside the hysteresis');
        x.eng.rpm = 3400; await x.a.tick(); assert.deepStrictEqual(x.sent, ['CLOSED', 'OEM', 'CLOSED']);
    });
    await t('limit 3,000: paused at 3,200', async () => {
        const x = auto({ hold: 'off', closeLimit: '3000' }); await x.a.press('CLOSED'); x.eng.rpm = 3200; await x.a.tick();
        assert.deepStrictEqual(x.sent, ['CLOSED', 'OEM']);
    });
    await t('Close pressed above the limit: OEM sent, Close resumes when the rpm drops', async () => {
        const x = auto({ hold: 'off' }); x.eng.rpm = 4500; await x.a.press('CLOSED'); assert.deepStrictEqual(x.sent, ['OEM']);
        x.eng.rpm = 2000; await x.a.tick(); assert.deepStrictEqual(x.sent, ['OEM', 'CLOSED']);
    });
    await t('limit Never: no pause', async () => {
        const x = auto({ hold: 'off', closeLimit: 'off' }); await x.a.press('CLOSED'); x.eng.rpm = 6500; await x.a.tick(); assert.deepStrictEqual(x.sent, ['CLOSED']);
    });
    await t('fail-safe, manual: rpm lost -> OEM latched, stays OEM when the rpm returns, Close again resumes', async () => {
        const x = auto({ hold: 'off' }); await x.a.press('CLOSED'); x.eng.rpm = null; await x.a.tick();
        assert.deepStrictEqual(x.sent, ['CLOSED', 'OEM']); assert.strictEqual(x.a.selected(), 'OEM'); assert.ok(/select CLOSE again/.test(x.a.note().text));
        await x.a.tick(); assert.strictEqual(x.sent.length, 2, 'sent once');
        x.eng.rpm = 1200; await x.a.tick(); assert.deepStrictEqual(x.sent, ['CLOSED', 'OEM'], 'latched');
        await x.a.press('CLOSED'); assert.deepStrictEqual(x.sent, ['CLOSED', 'OEM', 'CLOSED']); assert.strictEqual(x.a.note(), null);
    });
    await t('fail-safe, manual: Close pressed with no rpm yet -> OEM latched', async () => {
        const x = auto({ hold: 'off' }); x.eng.rpm = null; await x.a.press('CLOSED'); assert.deepStrictEqual(x.sent, ['OEM']);
        x.eng.rpm = 900; await x.a.tick(); assert.deepStrictEqual(x.sent, ['OEM']);
    });
    await t('fail-safe, manual: hold stops repeating Close after the latch', async () => {
        const x = auto(); await x.a.press('CLOSED'); x.eng.rpm = null; await x.a.tick(); const n = x.sent.length; await sleep(200);
        assert.strictEqual(x.sent.length, n); assert.strictEqual(x.sent[n - 1], 'OEM');
    });
    await t('fail-safe, Drive mode: Eco Pro, rpm lost -> OEM paused, Close back when the rpm returns low', async () => {
        const x = auto({ hold: 'off' }); await x.a.driveMode(7); x.eng.rpm = null; await x.a.tick();
        assert.deepStrictEqual(x.sent, ['CLOSED', 'OEM']); assert.strictEqual(x.a.selected(), 'DRIVE');
        assert.ok(/RPM signal lost · Close paused/.test(x.a.note().text));
        await x.a.tick(); assert.strictEqual(x.sent.length, 2, 'sent once');
        x.eng.rpm = 1200; await x.a.tick(); assert.deepStrictEqual(x.sent, ['CLOSED', 'OEM', 'CLOSED']);
    });
    await t('fail-safe, Drive mode: rpm back but high -> paused until below the limit - 500', async () => {
        const x = auto({ hold: 'off' }); await x.a.driveMode(7); x.eng.rpm = null; await x.a.tick();
        x.eng.rpm = 3800; await x.a.tick(); assert.deepStrictEqual(x.sent, ['CLOSED', 'OEM']); assert.ok(/above 4,000/.test(x.a.note().text));
        x.eng.rpm = 3000; await x.a.tick(); assert.deepStrictEqual(x.sent, ['CLOSED', 'OEM', 'CLOSED']);
    });
    await t('fail-safe, Drive mode: Sport -> Eco Pro with no rpm -> OEM (not Close)', async () => {
        const x = auto({ hold: 'off' }); x.eng.rpm = null; await x.a.driveMode(1); await x.a.driveMode(7); assert.deepStrictEqual(x.sent, ['OPEN', 'OEM']);
        x.eng.rpm = 800; await x.a.tick(); assert.deepStrictEqual(x.sent, ['OPEN', 'OEM', 'CLOSED']);
    });
    await t('fail-safe, Drive mode: hold does not resend Close while paused', async () => {
        const x = auto(); await x.a.driveMode(7); x.eng.rpm = null; await x.a.tick(); const n = x.sent.length; await sleep(200);
        assert.strictEqual(x.sent.length, n);
    });
    await t('fail-safe off when Disarmed (simulated): Close with no rpm', async () => {
        const x = auto({ hold: 'off' }, false); x.eng.rpm = null; await x.a.press('CLOSED'); await x.a.tick(); assert.deepStrictEqual(x.sent, ['CLOSED']);
        const y = auto({ hold: 'off' }, false); y.eng.rpm = null; await y.a.driveMode(7); await y.a.tick(); assert.deepStrictEqual(y.sent, ['CLOSED']);
    });
    await t('fail-safe off with the limit Never', async () => {
        const x = auto({ hold: 'off', closeLimit: 'off' }); x.eng.rpm = null; await x.a.press('CLOSED'); await x.a.tick(); assert.deepStrictEqual(x.sent, ['CLOSED']);
        const y = auto({ hold: 'off', closeLimit: 'off' }); y.eng.rpm = null; await y.a.driveMode(7); await y.a.tick(); assert.deepStrictEqual(y.sent, ['CLOSED']);
    });
    await t('the fail-safe never touches Open or OEM', async () => {
        const x = auto({ hold: 'off' }); x.eng.rpm = null; await x.a.press('OPEN'); await x.a.tick(); await x.a.press('OEM'); await x.a.tick();
        assert.deepStrictEqual(x.sent, ['OPEN', 'OEM']);
    });
    await t('Open is never paused by the rpm', async () => {
        const x = auto({ hold: 'off' }); await x.a.press('OPEN'); x.eng.rpm = 6500; await x.a.tick(); assert.deepStrictEqual(x.sent, ['OPEN']);
    });
    await t('a held Close paused: hold stops, resumes after', async () => {
        const x = auto(); await x.a.press('CLOSED'); x.eng.rpm = 4600; await x.a.tick(); const n = x.sent.length; await sleep(200);
        assert.strictEqual(x.sent.length, n, 'repeating while paused'); x.eng.rpm = 1500; await x.a.tick(); await sleep(150);
        assert.ok(x.sent.filter((m) => m === 'CLOSED').length >= 3); await x.a.press('OEM');
    });
    await t('Drive mode turned on with Sport already selected: Open sent', async () => {
        const x = auto({ driveLink: 'off', hold: 'off' }); await x.a.driveMode(2); x.s.driveLink = 'on'; await x.a.settingsChanged('driveLink');
        assert.deepStrictEqual(x.sent, ['OPEN']);
    });
    await t('ignition on again (link up): the wanted mode is sent again', async () => {
        const x = auto({ hold: 'off' }); await x.a.driveMode(1); await x.a.linkUp(); assert.deepStrictEqual(x.sent, ['OPEN', 'OPEN']);
    });
}

/* --------------------------------------------------------------------------- controller + fake DME -- */

const hx = (a) => a.map((b) => b.toString(16).padStart(2, '0')).join(' ');
function car(o) {
    o = o || {};
    const dme = { tester: 9000, sent: [] };
    let cb;
    const frame = (u, d) => setTimeout(() => cb && cb({ udsResponse: Buffer.from([0, 0, 0, 0, 0, 0, 0x12, 0, 0].concat(u)) }), d || 5);
    return {
        dme,
        signals: {
            async proxy() { return {}; },
            async on(p, e, f) { cb = f; },
            async onAvailable(p, f) { f(true); },
            async call(p, m, req) {
                const sid = req.serviceID, d = [...req.udsData];
                dme.sent.push(hx([sid].concat(d)));
                // another app (X M Vitals) on the same link: its replies arrive too
                if (o.vitals && !(o.vitalsOnlyAfterStart && !o.started)) { frame([0x62, 0x40, 0x0A, 1, 2], 1); frame([0x7F, 0x22, 0x31], 2); }
                if (sid === 0x22) {
                    const did = (d[0] << 8) | d[1];
                    if (did === 0xF190) frame([0x62, 0xF1, 0x90].concat([...'WBATEST'].map((c) => c.charCodeAt(0))));
                    else if (did === 0x62FD && o.noReadBack) frame([0x7F, 0x22, 0x31]);       // a G42: the commanded % not given
                    else if (did === 0x62FD) frame([0x62, 0x62, 0xFD, dme.tester >> 8, dme.tester & 255]);
                    else if (did === 0x64FD) frame([0x62, 0x64, 0xFD, 0]);
                    else frame([0x7F, 0x22, 0x31]);
                } else if (sid === 0x2F) {
                    if (o.needSession) frame([0x7F, 0x2F, 0x7F], o.slow || 5);
                    else {
                        if (d[2] === 3) dme.tester = (d[3] << 8) | d[4];
                        if (d[2] === 0) dme.tester = 9000;
                        frame([0x6F].concat(d), o.slow || 5);
                    }
                }
                return 'NO_ERROR';
            },
        },
    };
}
async function controller(o, arm) {
    const c = car(o), s = { arm: arm || 'on' };
    const ctl = new Controller({ log: quiet, signals: c.signals, settings: { get: (k) => s[k] }, spec: {} });
    await ctl.start();
    return { c, ctl, f2: () => c.dme.sent.filter((x) => x.startsWith('2f')) };
}
const shown = (v) => (v.confirmed !== 'UNKNOWN' ? v.confirmed : v.requested);

async function controllerTests() {
    await t('controller, Disarmed: nothing sent, not even reads', async () => {
        const x = await controller({}, 'off'); for (const m of ['OPEN', 'CLOSED', 'OEM']) await x.ctl.setMode(m);
        assert.strictEqual(x.c.dme.sent.length, 0);
    });
    await t('controller, Armed start: only reads (no 2F)', async () => {
        const x = await controller(); assert.strictEqual(x.f2().length, 0); assert.ok(x.c.dme.sent.length > 0);
    });
    await t('controller: Open / Close / OEM bytes', async () => {
        const x = await controller(); await x.ctl.setMode('OPEN'); await x.ctl.setMode('CLOSED'); await x.ctl.setMode('OEM');
        assert.deepStrictEqual(x.f2(), ['2f 60 fd 03 03 e8', '2f 60 fd 03 23 28', '2f 60 fd 00']);
    });
    await t('controller: Open accepted and shown OPEN', async () => {
        const x = await controller(); await x.ctl.setMode('OPEN'); const v = x.ctl.view();
        assert.strictEqual(v.accepted, true); assert.strictEqual(shown(v), 'OPEN');
    });
    await t('controller, another app on the link + the DME refuses: refusal shown, not accepted', async () => {
        const o = { vitals: true, vitalsOnlyAfterStart: true, needSession: true }; const x = await controller(o); o.started = true;
        await x.ctl.setMode('OPEN'); const v = x.ctl.view(); assert.strictEqual(v.accepted, false); assert.ok(/session/.test(v.error || ''), v.error);
    });
    await t('controller, another app on the link + the DME takes Open: accepted, shown OPEN', async () => {
        const o = { vitals: true, vitalsOnlyAfterStart: true }; const x = await controller(o); o.started = true;
        await x.ctl.setMode('OPEN'); const v = x.ctl.view(); assert.strictEqual(v.accepted, true); assert.strictEqual(shown(v), 'OPEN');
    });
    await t('flap refused: "not now" said as such, 611E named only by a DME that has it', async () => {
        const { Mg1ElAgk } = require(path.join(APP, 'real_adapters.js'));
        const no = (nrc, reason) => ({ ok: false, nrc: nrc, reason: reason });
        const say = async (el, ger) => {
            const a = Object.assign(Object.create(Mg1ElAgk), { armed: true });
            const r = await a.closed({ dme: 0x12, flapUnits: [{ addr: 0x12, el: true, ger: true }], sendToDme: async (sid, d) => (d[0] === 0x60 ? el : ger) });
            assert.strictEqual(r.accepted, false); return r.detail;
        };
        const now = no(0x22, 'conditions not correct'), range = no(0x31, 'out of range');
        assert.strictEqual(await say(now, range), 'the engine refuses it right now (conditions not correct)');
        assert.strictEqual(await say(range, range), 'out of range');
        assert.strictEqual(await say(range, now), '60FD out of range, 611E conditions not correct');
        assert.strictEqual(await say(now, no(0x33, 'locked')), '60FD conditions not correct, 611E locked');
    });
    await t('controller: OEM pressed during an Open in flight is queued and sent after', async () => {
        const x = await controller({ slow: 150 }); const p = x.ctl.setMode('OPEN'); await sleep(20); await x.ctl.setMode('OEM'); await p; await sleep(400);
        assert.deepStrictEqual(x.f2(), ['2f 60 fd 03 03 e8', '2f 60 fd 00']); assert.strictEqual(x.ctl.view().requested, 'OEM');
    });
}

/* ----------------------------------------------------------------- MHD: its own flap setting, read back -- */

const FLAP_READ = '23 24 b0 00 60 e5 00 01';
/** An armed car with an MHD DME (or, tuner 'off', the same one driven with BMW's job), controller and auto as main.js wires them. */
async function mhdCar(o) {
    o = Object.assign({ tuner: 'mhd', flap: 0, rom: [0x08, 0, 0, 0x5C, 0x64, 0x14, 0x6E, 0x06], set: {} }, o);
    const dme = { flap: o.flap, sent: [], refuse: false }, s = Object.assign({ arm: 'on', tuner: o.tuner, driveLink: 'off', hold: 'on', closeLimit: '4000' }, o.set);
    let cb;
    const signals = {
        async proxy() { return {}; }, async on(p, e, f) { cb = f; }, async onAvailable(p, f) { f(true); },
        async call(p, m, req) {
            const sid = req.serviceID, d = [...req.udsData];
            dme.sent.push(hx([sid].concat(d)));
            let r = [0x7F, sid, sid === 0x2F && dme.refuse ? dme.refuse : 0x31];
            if (sid === 0x22 && d[0] === 0xF1 && d[1] === 0x90) r = [0x62, 0xF1, 0x90, 0x57];
            if (sid === 0x22 && d[0] === 0xF1 && d[1] === 0x01) r = [0x62, 0xF1, 0x01, 1, 1].concat(o.rom);
            if (sid === 0x22 && d[0] === 0x62 && d[1] === 0xFD && !o.noBmw) r = [0x62, 0x62, 0xFD, 0x23, 0x28];
            if (sid === 0x23) r = hx([sid].concat(d)) === FLAP_READ ? [0x63, dme.flap] : r;
            if (sid === 0x2F && !dme.refuse && !(o.noFlap && d[0] === 2 && d.length === 2)) { if (d[0] === 2 && d.length === 2) dme.flap = d[1]; r = [0x6F].concat(d); }
            if (o.foreign && sid === 0x22 && d[1] === 0x01) setTimeout(() => cb({ udsResponse: Buffer.from([0, 0, 0, 0, 0, 0, 0x12, 0, 0, 0x7F, 0x22, 0x31]) }), 1);
            setTimeout(() => cb({ udsResponse: Buffer.from([0, 0, 0, 0, 0, 0, 0x12, 0, 0].concat(r)) }), 2);
            return 'NO_ERROR';
        },
    };
    const ctl = new Controller({ log: quiet, signals, settings: { get: (k) => s[k] }, spec: {} });
    const eng = { rpm: 900 };
    const a = new AutoFlap({ controller: ctl, get: (k) => s[k], set: (k, v) => { s[k] = v; }, rpm: () => eng.rpm, ignitionOn: () => true, log: quiet, holdMs: 40 });
    const repick = ctl.repick.bind(ctl);                                                // as main.js
    ctl.repick = async () => { const st = await repick(); await a.dmeRead(st.confirmed); return st; };
    if (o.drive) await a.driveMode(o.drive);                                              // it arrives before the DME is found
    await ctl.start();
    return { dme, s, ctl, a, eng, poll: async () => { const m = await ctl.readMhd(); if (m) a.observe(m); },
        set: async (k, v) => { s[k] = v; await (k === 'arm' ? ctl.refresh() : ctl.repick()); await a.settingsChanged(k); },
        view: () => { const v = ctl.view(); v.requested = a.desired; return { word: shown(v), lit: a.selected() }; },
        f2: () => dme.sent.filter((x) => x.startsWith('2f')) };
}

async function mhdTests() {
    const is = (x, mode) => assert.deepStrictEqual(x.view(), { word: mode, lit: mode });
    await t('MHD: the flap as the DME has it is shown at the start, nothing is sent', async () => {
        for (const [v, mode] of [[0, 'OEM'], [1, 'OPEN'], [2, 'CLOSED']]) { const x = await mhdCar({ flap: v }); is(x, mode); assert.deepStrictEqual(x.f2(), []); }
    });
    await t('MHD: not known (another ROM): nothing selected, its memory not read; a press still goes and shows', async () => {
        const x = await mhdCar({ rom: [0x08, 0, 0, 0x30, 0x76, 1, 2, 3] }); is(x, null);
        assert.ok(!x.dme.sent.some((c) => c.startsWith('23')));
        await x.a.press('OPEN'); assert.deepStrictEqual(x.f2(), ['2f 02 01']); is(x, 'OPEN');
    });
    await t('MHD: Open / Close / OEM are MHD\'s commands, sent once: no hold, no rpm guard', async () => {
        const x = await mhdCar(); await x.a.press('OPEN'); await x.a.press('CLOSED'); x.eng.rpm = 6500; await x.a.tick(); x.eng.rpm = null; await x.a.tick(); await sleep(120);
        assert.deepStrictEqual(x.f2(), ['2f 02 01', '2f 02 02']); is(x, 'CLOSED'); assert.strictEqual(x.a.note(), null);
        await x.a.press('OEM'); assert.strictEqual(x.dme.flap, 0);
    });
    await t('MHD: a change in its own menu shows, and is not undone, also when the link comes back', async () => {
        const x = await mhdCar(); await x.a.press('OPEN'); x.dme.flap = 2; await x.poll(); is(x, 'CLOSED');
        x.dme.flap = 0; await x.ctl.refresh(); await x.a.linkUp(); is(x, 'OEM'); assert.deepStrictEqual(x.f2(), ['2f 02 01']);
    });
    await t('MHD: a command the DME refused is not repeated, and the next read shows what the DME has', async () => {
        const x = await mhdCar(); x.dme.refuse = 0x22; await x.a.press('OPEN'); assert.strictEqual(x.ctl.view().accepted, false);
        await x.poll(); is(x, 'OEM'); await sleep(120); assert.strictEqual(x.f2().length, 1);
    });
    await t('MHD picked, its command not in the DME: BMW\'s job, held, and kept to; MHD picked again asks again', async () => {
        const x = await mhdCar({ noFlap: true }); await x.a.press('OPEN');
        assert.deepStrictEqual(x.f2().slice(0, 2), ['2f 02 01', '2f 60 fd 03 03 e8']); assert.strictEqual(x.ctl.view().accepted, true); assert.strictEqual(x.a.selected(), 'OPEN');
        await sleep(120); assert.ok(x.f2().length >= 3, 'held');
        await x.ctl.refresh(); assert.strictEqual(x.a.selected(), 'OPEN', 'looking for the DME again changes nothing');
        await x.poll(); await x.a.press('OEM'); assert.strictEqual(x.f2().pop(), '2f 60 fd 00');
        assert.strictEqual(x.f2().filter((c) => c.startsWith('2f 02')).length, 1, 'MHD\'s asked once');
        await x.set('tuner', 'off'); await x.set('tuner', 'mhd'); await x.a.press('OPEN'); assert.strictEqual(x.f2().filter((c) => c.startsWith('2f 02')).length, 2);
        await x.a.press('OEM');
    });
    await t('MHD picked, its command not in the DME: Close by BMW\'s rpm guard from the first press', async () => {
        for (const rpm of [6000, null]) {
            const x = await mhdCar({ noFlap: true }); x.eng.rpm = rpm; await x.a.press('CLOSED');
            assert.deepStrictEqual(x.f2(), ['2f 02 02', '2f 60 fd 00'], 'no Close at ' + rpm + ' rpm'); assert.strictEqual(x.a.note().warn, true);
            if (rpm) { x.eng.rpm = 2000; await x.a.tick(); assert.strictEqual(x.f2().pop(), '2f 60 fd 03 23 28', 'back under the limit'); await x.a.press('OEM'); }
        }
    });
    await t('MHD\'s command not in the DME, nor BMW\'s flap job: refused, nothing else sent', async () => {
        const x = await mhdCar({ noFlap: true, noBmw: true }); await x.a.press('OPEN'); assert.deepStrictEqual(x.f2(), ['2f 02 01']); assert.strictEqual(x.ctl.view().accepted, false);
    });
    await t('MHD, Drive mode: applied once the DME is found, then on every change', async () => {
        const x = await mhdCar({ set: { driveLink: 'on' }, drive: 1 }); assert.deepStrictEqual(x.f2(), ['2f 02 01']); assert.strictEqual(x.a.selected(), 'DRIVE');
        await x.a.driveMode(4); assert.strictEqual(x.dme.flap, 0);
        const y = await mhdCar({ set: { driveLink: 'on' }, drive: 4, flap: 1 }); assert.strictEqual(y.dme.flap, 0, 'Comfort over a flap left open');
        const z = await mhdCar({ set: { driveLink: 'on' }, drive: 1, flap: 1 }); assert.deepStrictEqual(z.f2(), [], 'as wanted already');
    });
    await t('MHD: a read that crosses a press, or ends after MHD was given up, is dropped', async () => {
        const x = await mhdCar(); const p = x.ctl.readMhd(); await x.a.press('OPEN'); assert.strictEqual(await p, null);
        const q = x.ctl.readMhd(); await x.set('tuner', 'off'); assert.strictEqual(await q, null);
    });
    await t('MHD: the refusal of another read is not the answer to the ROM check', async () => { is(await mhdCar({ flap: 1, foreign: true }), 'OPEN'); });
    await t('MHD picked while BMW\'s Open is held: the hold ends, MHD\'s setting shown', async () => {
        const x = await mhdCar({ tuner: 'off', flap: 2 }); await x.a.press('OPEN'); await x.set('tuner', 'mhd'); is(x, 'CLOSED');
        const n = x.f2().length; await sleep(120); assert.strictEqual(x.f2().length, n);
    });
    await t('MHD given up: its setting stays, and is not sent as BMW\'s job', async () => {
        const x = await mhdCar({ flap: 1 }); await x.set('tuner', 'off'); await x.a.linkUp(); await x.set('arm', 'on'); await sleep(120);
        assert.deepStrictEqual(x.f2(), []); assert.strictEqual(x.dme.flap, 1); assert.strictEqual(x.a.selected(), 'OEM');
        await x.a.press('OPEN'); assert.strictEqual(x.f2()[0], '2f 60 fd 03 03 e8'); await x.a.press('OEM');
    });
    await t('BMW\'s Close paused or latched by the rpm guard, then MHD picked: nothing sent, no warning left', async () => {
        for (const rpm of [5000, null]) {
            const x = await mhdCar({ tuner: 'off' }); await x.a.press('CLOSED'); x.eng.rpm = rpm; await x.a.tick();
            x.s.tuner = 'mhd'; const p = x.ctl.repick(); await x.a.tick(); await p; await x.a.tick();
            assert.ok(!x.f2().some((c) => c.startsWith('2f 02'))); assert.strictEqual(x.a.note(), null); is(x, 'OEM');
        }
    });
    await t('MHD: a press during the read after the link came back stands', async () => {
        const x = await mhdCar(); const p = x.ctl.repick(); await x.a.press('OPEN'); await p; await x.a.linkUp(); await x.poll();
        assert.deepStrictEqual(x.f2(), ['2f 02 01']); is(x, 'OPEN');
    });
    await t('MHD given up with Drive mode on: BMW\'s job for the driving mode', async () => {
        const x = await mhdCar({ set: { driveLink: 'on', hold: 'off' }, drive: 1 }); await x.set('tuner', 'off'); assert.strictEqual(x.f2().pop(), '2f 60 fd 03 03 e8');
    });
    await t('MHD, Disarmed: nothing sent, not even reads', async () => {
        const x = await mhdCar({ set: { arm: 'off' } }); await x.a.press('OPEN'); assert.deepStrictEqual(x.dme.sent, []);
    });
}

/* ------------------------------------------------------------------------------- picture + screen -- */


/* ------------------------------------------------------------------------------------------ mc_exhaust.js -- */

function rig(o) {
    o = o || {};
    const c = car(o), values = Object.assign({ arm: 'off', hold: 'on', closeLimit: '4000', driveLink: 'off' }, o.set || {});
    const listeners = [], watched = [], timers = [];
    let proxies = 0, panicFn = null, changes = 0;
    let avail = null;
    const signals = Object.assign({}, c.signals, {
        async proxy() { proxies++; return {}; },
        async onAvailable(p, f) { avail = f; f(true); },
        watch(iface, inst, handlers) { watched.push({ iface, handlers }); return Promise.resolve({}); },
    });
    const settings = { get: (k) => values[k], set: (k, v) => { values[k] = v; listeners.forEach((f) => f(k, v)); }, onChange: (f) => listeners.push(f) };
    const d = Object.assign({ rpm: 900, condition: 8, demo: false }, o.car || {});
    const kitCar = { data: () => d, lastCar: Date.now() };
    const ctx = { log: o.log || quiet, signals, settings, spec: {}, onPanic: (f) => { panicFn = f; } };
    const ex = exhaust(ctx, kitCar, () => { changes++; }, { setInterval: (f, ms) => { timers.push([f, ms]); return timers.length; },
        atStartMs: o.atStartMs || 0, setTimeout: o.setTimeout, now: o.now });
    return { avail: (on) => avail(on), ex, c, values, watched, timers, d, proxies: () => proxies, panic: (on) => panicFn(on), changes: () => changes,
        f2: () => c.dme.sent.filter((x) => x.startsWith('2f')) };
}

async function wiringTests() {
    await t('wiring, Disarmed (the default): no link opened, nothing sent, a press only simulates', async () => {
        const r = rig();
        for (const m of ['OPEN', 'CLOSED', 'OEM', 'DRIVE']) await r.ex.press(m);
        await sleep(30);
        assert.strictEqual(r.proxies(), 0); assert.strictEqual(r.c.dme.sent.length, 0);
        assert.strictEqual(r.ex.started, false); assert.strictEqual(r.watched.length, 0);
        assert.strictEqual(r.ex.view().armed, false);
    });
    await t('wiring: Armed on the page -> the driving mode watched, the engine unit found, only reads', async () => {
        const r = rig();
        await r.ex.setArmed(true);
        assert.strictEqual(r.values.arm, 'on');
        assert.ok(r.watched.some((w) => w.iface === 'de.bmw.infotainment.drivingexcitement.FES'));
        assert.ok(r.timers.some((x) => x[1] === 250), 'the rpm guard ticks');
        assert.strictEqual(r.f2().length, 0); assert.ok(r.c.dme.sent.length > 0);
        assert.ok(r.ex.view().dme, 'the engine unit answers');
    });
    await t('wiring, Armed: Open / Close / Car\'s own send BMW\'s flap job to the DME', async () => {
        const r = rig({ set: { arm: 'on' } });
        await r.ex.start();
        await r.ex.press('OPEN'); await r.ex.press('CLOSED'); await r.ex.press('OEM');
        await sleep(30);
        assert.deepStrictEqual(r.f2(), ['2f 60 fd 03 03 e8', '2f 60 fd 03 23 28', '2f 60 fd 00']);
        assert.strictEqual(r.ex.view().selected, 'OEM');
    });
    await t('wiring, Armed: an accepted command shows as the flap\'s state when the car does not read it back (a G42)', async () => {
        const said = [];
        const r = rig({ set: { arm: 'on' }, noReadBack: true, log: { info: (s) => said.push(s), warn() {}, error() {} } });
        await r.ex.start();
        await r.ex.press('OPEN'); await sleep(30);
        let v = r.ex.view();
        assert.strictEqual(v.confirmed, 'UNKNOWN');                     // the controller still says it was not read back
        assert.strictEqual(v.flap, 'OPEN'); assert.strictEqual(v.flapBy, 'accepted');
        await r.ex.controller.setMode('OPEN'); await sleep(10);        // the hold's resend: not logged again
        await r.ex.press('CLOSED'); await sleep(30);
        v = r.ex.view();
        assert.strictEqual(v.flap, 'CLOSED'); assert.strictEqual(v.flapBy, 'accepted');
        const lines = said.filter((l) => /^exhaust: flap /.test(l));
        assert.deepStrictEqual(lines, ['exhaust: flap OPEN, accepted by the engine unit (it does not report the position)',
            'exhaust: flap CLOSED, accepted by the engine unit (it does not report the position)']);
    });
    await t('wiring, Armed: a flap read back from the engine unit is shown and logged as read back', async () => {
        const said = [];
        const r = rig({ set: { arm: 'on' }, log: { info: (s) => said.push(s), warn() {}, error() {} } });
        await r.ex.start();
        await r.ex.press('OPEN'); await sleep(30);
        const v = r.ex.view();
        assert.strictEqual(v.flap, 'OPEN'); assert.strictEqual(v.flapBy, 'read');
        assert.deepStrictEqual(said.filter((l) => /^exhaust: flap /.test(l)), ['exhaust: flap OPEN, read back from the engine unit']);
    });
    await t('flapNow: read back wins, then the accepted mode, a refusal is no state', async () => {
        assert.deepStrictEqual(flapNow({ confirmed: 'CLOSED', accepted: true, requested: 'OPEN' }), { flap: 'CLOSED', by: 'read' });
        assert.deepStrictEqual(flapNow({ confirmed: 'UNKNOWN', accepted: true, requested: 'OEM' }), { flap: 'OEM', by: 'accepted' });
        assert.deepStrictEqual(flapNow({ confirmed: 'UNKNOWN', accepted: false, requested: 'OPEN' }), { flap: null, by: 'refused' });
        assert.deepStrictEqual(flapNow({ confirmed: 'UNKNOWN', accepted: null, requested: 'OEM' }), { flap: null, by: 'none' });
    });
    await t('wiring, Disarmed: the simulated state is shown as simulated, never as accepted by the car', async () => {
        const r = rig();
        await r.ex.press('OPEN'); await sleep(30);
        assert.strictEqual(r.ex.view().flapBy, 'sim');
    });
    await t('wiring: Drive mode follows the driving mode (Sport -> Open, Eco Pro -> Close)', async () => {
        const r = rig({ set: { arm: 'on' } });
        await r.ex.start();
        await r.ex.press('DRIVE');
        const fes = r.watched.find((w) => w.iface === 'de.bmw.infotainment.drivingexcitement.FES').handlers;
        fes.statusFESVehicleDynamicSwitchHMI({ actualValueModeDrivingExperience: 1 }); await sleep(40);
        fes.statusFESVehicleDynamicSwitchHMI({ actualValueModeDrivingExperience: 7 }); await sleep(40);
        assert.deepStrictEqual(r.f2().slice(-2), ['2f 60 fd 03 03 e8', '2f 60 fd 03 23 28']);
        assert.strictEqual(r.values.driveLink, 'on'); assert.strictEqual(r.ex.view().selected, 'DRIVE');
    });
    await t('wiring: switched off on the page -> the flap handed back (OEM) first, then nothing more goes out', async () => {
        const r = rig({ set: { arm: 'on' } });
        await r.ex.start();
        await r.ex.press('OPEN');
        await r.ex.setArmed(false);
        await sleep(30);
        assert.deepStrictEqual(r.f2(), ['2f 60 fd 03 03 e8', '2f 60 fd 00']);
        assert.strictEqual(r.values.arm, 'off');
        const n = r.c.dme.sent.length;
        await r.ex.press('OPEN'); await sleep(30);
        assert.strictEqual(r.c.dme.sent.length, n, 'Disarmed again: nothing sent');
    });
    await t('wiring: Stop all -> the flap handed back, Open refused until it ends', async () => {
        const r = rig({ set: { arm: 'on' } });
        await r.ex.start();
        await r.ex.press('OPEN'); await sleep(20);
        r.panic(true); await sleep(30);
        assert.strictEqual(r.f2()[r.f2().length - 1], '2f 60 fd 00');
        const n = r.f2().length;
        await r.ex.press('OPEN'); await sleep(20);
        assert.strictEqual(r.f2().length, n); assert.strictEqual(r.ex.view().panicked, true);
        r.panic(false);
        await r.ex.press('OPEN'); await sleep(20);
        assert.strictEqual(r.f2()[r.f2().length - 1], '2f 60 fd 03 03 e8');
    });
    await t('wiring: the rpm guard uses live engine speed only (demo and stale values count as none)', async () => {
        const r = rig({ set: { arm: 'on' } });
        await r.ex.start();
        r.d.rpm = 4600; await r.ex.press('CLOSED'); await sleep(30);
        assert.strictEqual(r.f2()[r.f2().length - 1], '2f 60 fd 00', 'Close above 4,000 rpm: the car keeps the flap');
        r.d.demo = true; r.d.rpm = 1000; await r.ex.press('CLOSED'); await sleep(30);
        assert.strictEqual(r.f2()[r.f2().length - 1], '2f 60 fd 00', 'demo engine speed: Close not held');
    });
}

/* ------------------------------------------------------------------------- 230i 1.1.8: a lighter link -- */

async function lighterTests() {
    const reads = (c) => c.dme.sent.filter((x) => x === '22 62 fd' || x === '22 64 fd').length;
    await t('1.1.8: the hold\'s repeat of the same mode is not read back again within a minute; a new mode is', async () => {
        let now = 1000000;
        const r = rig({ set: { arm: 'on' }, now: () => now });
        await r.ex.start();
        const ctl = r.ex.controller;
        await ctl.setMode('OPEN');
        const r0 = reads(r.c);
        assert.strictEqual(ctl.state.confirmed, 'OPEN');
        now += 15000; await ctl.setMode('OPEN');               // the hold, 15 s on
        now += 15000; await ctl.setMode('OPEN');
        assert.strictEqual(reads(r.c), r0, 'no read-back for the repeats');
        assert.strictEqual(ctl.state.confirmed, 'OPEN', 'the last read-back stands');
        assert.strictEqual(r.ex.view().flapBy, 'read');
        assert.strictEqual(r.f2().length, 3, 'the command itself still goes every time');
        now += READBACK_MS; await ctl.setMode('OPEN');           // a minute on: read back again
        assert.strictEqual(reads(r.c), r0 + 2);
        await ctl.setMode('CLOSED');                              // another mode: read back at once
        assert.strictEqual(reads(r.c), r0 + 4);
        assert.strictEqual(ctl.state.confirmed, 'CLOSED');
        await ctl.setMode('OEM');
        assert.strictEqual(reads(r.c), r0 + 6);
        await ctl.refresh();                                      // a refresh still reads
        assert.ok(reads(r.c) > r0 + 6);
    });
    await t('1.1.8: the hold through auto.js: Open goes every 15 s, read back once', async () => {
        let now = 1000000;
        const r = rig({ set: { arm: 'on' }, now: () => now });
        await r.ex.start();
        await r.ex.press('OPEN'); await sleep(30);
        const r0 = reads(r.c), f0 = r.f2().length;
        for (let i = 0; i < 3; i++) { now += 15000; await r.ex.controller.setMode(r.ex.auto.effective()); }
        assert.strictEqual(r.f2().length, f0 + 3); assert.strictEqual(reads(r.c), r0);
    });
    await t('1.1.8: a refused command is read back next time (no stale read-back kept)', async () => {
        const r = rig({ set: { arm: 'on' }, needSession: true });
        await r.ex.start();
        await r.ex.controller.setMode('OPEN'); const r0 = reads(r.c);
        await r.ex.controller.setMode('OPEN');
        assert.strictEqual(reads(r.c), r0 + 2);
    });
    await t('1.1.8: Armed at the app\'s start, the engine unit is looked for after the wait, not at once', async () => {
        const waits = [];
        const r = rig({ set: { arm: 'on' }, atStartMs: 5000, setTimeout: (f, ms) => { waits.push([f, ms]); return waits.length; } });
        await sleep(30);
        assert.strictEqual(r.c.dme.sent.length, 0, 'nothing on the link during the wait');
        assert.ok(r.watched.some((w) => w.iface === 'de.bmw.infotainment.drivingexcitement.FES'), 'the driving mode watched at once');
        assert.deepStrictEqual(waits.map((w) => w[1]), [5000]);
        waits[0][0](); await r.ex.start();
        assert.ok(r.c.dme.sent.length > 0 && r.f2().length === 0, 'then the look-up, reads only');
        assert.ok(r.ex.view().dme);
    });
    await t('1.1.8: a press during the start\'s wait ends it and goes to the car, not the simulator', async () => {
        const waits = [];
        const r = rig({ set: { arm: 'on' }, atStartMs: 5000, setTimeout: (f, ms) => { waits.push([f, ms]); return waits.length; } });
        await sleep(10);
        await r.ex.press('OPEN'); await sleep(30);
        assert.deepStrictEqual(r.f2(), ['2f 60 fd 03 03 e8']);
        assert.strictEqual(r.ex.view().flapBy, 'read');
    });
    await t('1.1.8: armed by hand on the page, no wait', async () => {
        const waits = [];
        const r = rig({ atStartMs: 5000, setTimeout: (f, ms) => { waits.push([f, ms]); return waits.length; } });
        await r.ex.setArmed(true);
        assert.strictEqual(waits.length, 0); assert.ok(r.ex.view().dme);
    });
    await t('1.1.8: the link is told "available" again while it is: no new look-up; a real return: one', async () => {
        const r = rig({ set: { arm: 'on' } });
        await r.ex.start();
        const n0 = r.c.dme.sent.length;
        r.avail(true); r.avail(true); await sleep(60);
        assert.strictEqual(r.c.dme.sent.length, n0, 'nothing sent');
        r.avail(false); await sleep(30); r.avail(true); await sleep(80);
        assert.ok(r.c.dme.sent.some((x, i) => i >= n0 && x === '22 f1 90'), 'looked for again after a real return');
    });
}

(async () => {
    await autoTests();
    await controllerTests();
    await mhdTests();
    await wiringTests();
    await lighterTests();
    results.forEach((l) => console.log(l));
    const failed = results.filter((l) => l.startsWith('FAIL')).length;
    console.log(failed ? 'FAILED ' + failed + ' of ' + results.length + ' (exhaust flap)' : 'ok ' + results.length + '/' + results.length + ' checks (exhaust flap)');
    process.exit(failed ? 1 : 0);
})();
