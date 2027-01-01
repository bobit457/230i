'use strict';
// Settings > Health and Settings > QR log: short (mc_health.js, mc_shortlog.js), against a log made like the car's.
//   node tests/test_health.js
const path = require('path');
const fs = require('fs');
const os = require('os');
const zlib = require('zlib');
const Module = require('module');
const APP = path.join(__dirname, '..', 'apps', 'm230i_cabin');
const KIT = path.join(__dirname, '..', 'kit', 'runtime');
const load = Module._load;
Module._load = function (req, parent, isMain) {             // the app's ./kit/* is kit/runtime/* in the repo
    if (req.startsWith('./kit/')) return load.call(this, path.join(KIT, req.slice(6)), parent, isMain);
    return load.call(this, req, parent, isMain);
};
const SL = require(path.join(APP, 'mc_shortlog'));
const HS = require(path.join(APP, 'mc_health'));
const Q = require(path.join(KIT, 'qrlog'));
const { Recorder } = require(path.join(KIT, 'record'));

let fails = 0, checks = 0;
const ok = (c, msg) => { checks++; if (!c) { fails++; console.log('FAIL ' + msg); } else if (process.env.VERBOSE) console.log('PASS ' + msg); };

// a log as the kit writes it: 6 minutes of the car's usual lines (the hold's resends, the lights' writes, BMW's SDK at
// the start), a few warnings, the processor line once a minute
const T0 = Date.UTC(2027, 0, 1, 21, 37, 0);
const lines = [];
const at = (s, lvl, msg) => lines.push(new Date(T0 + s * 1000).toISOString() + ' ' + lvl + ' ' + msg);
at(0, 'INFO', 'starting m230i_cabin 1.1.9 (node up 2630 ms)');
at(1, 'WARN', 'this unit has no de.bmw.infrastructure.VehicleInformation: statusGearboxDrive (r) - running without it: the gear');
for (let i = 0; i < 12; i++) at(2, 'SDK_ERROR', 'Error: buildTypedProxy(de.bmw.x.Thing' + i + '@1) failed due to Error: fileAccess::readJsonFile failed due to Error: ENOENT');
at(3, 'SDK_ERROR', 'OnlineApp::initialized couldn\'t subscribe to pwfStatus due to { Error: VehicleDataImpl::init failed due to { Error: Failed to build proxy');
at(4, 'INFO', 'first frame done');
at(5, 'INFO', 'exhaust ready (source=car, adapter=Electric flap (MG1 / V8))');
for (let s = 10; s < 1500; s += 3) {
    at(s, 'INFO', 'UDS -> 12: 22 62 FD');
    at(s, 'INFO', 'lights: write +' + s * 1000 + ' ms bus 1 NAD 0: 120,60,254 at 100 for 60 s -> 6e da 5e, ' + (190 + s % 40) + ' ms');
    if (s % 15 === 1) { at(s, 'INFO', 'UDS -> DME 2F 60 FD 03 03 E8'); at(s, 'INFO', 'mode OPEN -> accepted=true confirmed=UNKNOWN (DME accepted)'); }
    if (s % 60 === 4) at(s, 'INFO', 'cpu ' + (50 + s % 30) + '% (4 cores, load 6.75) app 17% rss ' + (90 + s % 20) + 'MB, mem free 2886 of 7533MB, apps 15 1127MB');
    if (s % 9 === 0) at(s, 'INFO', 'image MAIN_GFX: shown after ' + s + ' ms');
}
at(200, 'SDK_ERROR', 'Error: promiseWithTimeout::promiseWithTimeout AnalyticsServiceImpl::sendPlatformEvent analytics internal timeout. Works as designed.');
at(250, 'WARN', 'cluster album: Park capability: DataPowerTrain2 getter unavailable');
at(1300, 'ERROR', 'exhaust: NRC 22 conditionsNotCorrect');
at(1310, 'WARN', 'tyres: no answer');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'health-'));
const file = path.join(dir, 'm230i_cabin.log');
fs.writeFileSync(file, lines.join('\n') + '\n');
const text = Q.logText(file);

// ---- the short log: errors and key events, fewer pages, the same codes as the full one ----
{
    const s = SL.short(text), sl = s.split('\n');
    ok(/-- 2027-01-01 \(UTC\)/.test(sl[0]), 'short: starts with its day, as the full log');
    ok(!/UDS -> |lights: write |image MAIN_GFX/.test(s), 'short: no resends, writes or frames');
    ok(!/buildTypedProxy|pwfStatus|analytics internal timeout/.test(s), 'short: BMW\'s usual start-up messages left out');
    ok(/WARN this unit has no/.test(s) && /ERROR exhaust: NRC 22/.test(s) && /WARN tyres: no answer/.test(s), 'short: the warnings and errors kept');
    ok(/starting m230i_cabin 1\.1\.9/.test(s) && /exhaust ready/.test(s) && /first frame done/.test(s), 'short: the start and the flap kept');
    ok(/mode OPEN -> accepted=true confirmed=UNKNOWN \(DME accepted\) \(x\d+\)$/m.test(s), 'short: the hold\'s resend once, with how often it came');
    ok((s.match(/^\d\d:\d\d:\d\d cpu /mg) || []).length === SL.CPU_LINES, 'short: the last ' + SL.CPU_LINES + ' processor lines');
    ok(sl.every((l) => l.length <= 175), 'short: every line short');
    ['medium', 'large', 'small'].forEach((size) => {
        const full = Q.pages(text, size, 'm230i_cabin 1.1.9'), short = Q.pages(s, size, 'm230i_cabin 1.1.9');
        ok(short.length <= 2 && short.length < full.length, size + ': the short log in ' + short.length + ' page(s), the full one ' + full.length);
    });
    // the same decoding as the full QR log: header line, then raw deflate with the kit's dictionary
    const dict = fs.readFileSync(path.join(KIT, 'qrlog-dict-1.txt'));
    const page = Q.pages(s, 'medium', 'm230i_cabin 1.1.9')[0], nl = page.indexOf(10);
    ok(/^MGULOG2 d1 m230i_cabin 1\.1\.9 1\/\d$/.test(page.slice(0, nl).toString()), 'short: an MGULOG2 code (' + page.slice(0, nl) + ')');
    const back = zlib.inflateRawSync(page.slice(nl + 1), { dictionary: dict }).toString();
    ok(/ERROR exhaust: NRC 22/.test(back) || /WARN tyres: no answer/.test(back), 'short: reads back with the kit\'s decoding');
    ok(SL.short('') === '(no errors or key events in the log)', 'short: an empty log says so');
    ok(SL.short(text, { max: 5 }).split('\n').filter((l) => !/^-- /.test(l)).length === 5, 'short: at most max lines, the newest');
}

// ---- plain words ----
{
    ok(SL.plain('Error: Proxy[HMIContext@HMI_CID]::waitUntilAvailable(60000) timed out').text === 'The car\'s screen software took over a minute to answer at the start', 'plain: the late screen software');
    ok(SL.plain('analytics internal timeout. Works as designed').harmless === true, 'plain: BMW\'s usage reporting is harmless');
    ok(/VehicleInformation signal/.test(SL.plain('this unit has no de.bmw.infrastructure.VehicleInformation: x').text), 'plain: a missing signal by its short name');
    const long = SL.plain('Error: ' + 'x'.repeat(300));
    ok(long.text.length <= 90 && !/^Error:/.test(long.text) && long.harmless === false, 'plain: an unknown message, cut short, not harmless');
    const p = SL.problems(text);
    const real = p.filter((x) => !x.harmless);
    ok(real.length === 4 && real[real.length - 1].text === 'The tyre pressures could not be read', 'problems: four real ones, the newest last (' + real.map((x) => x.text).join(' | ') + ')');
    const bmw = p.find((x) => /looked for a service/.test(x.text));
    ok(bmw && bmw.harmless && bmw.n === 12, 'problems: BMW\'s twelve the same, once with a count');
}

// ---- the health sheet: its numbers, the last errors, drawn inside the page, cheap to draw ----
{
    let t = T0 + 1400 * 1000, n = 0;
    const samples = [
        { cpu: 40, cpuSince: 'start', cores: 4, load: '1.2', app: null, rss: 88, counters: true, memFree: 2900, memTotal: 7533, apps: 15, appsMB: 1127 },
        { cpu: 62.4, cpuSince: 'last', cores: 4, load: '6.75', app: 17, rss: 110, counters: true, memFree: 2886, memTotal: 7533, apps: 15, appsMB: 1127 },
    ];
    let reads = 0;
    const sh = HS.healthSheet({ file, now: () => t, sample: () => samples[Math.min(n++, 1)], logText: () => { reads++; return text; } });
    let v = sh.view();
    ok(v.cards[0].big === 'Measuring...', 'health: the processor waits for a second reading');
    ok(v.cards[1].big === '2,900 MB free' && v.cards[1].small === 'of 7,533 MB', 'health: the head unit\'s memory');
    ok(v.cards[2].big === '88 MB' && /measuring/.test(v.cards[2].small), 'health: 230i\'s memory, its processor measuring');
    ok(v.cards[3].big === '1,127 MB' && v.cards[3].small === '15 apps running together', 'health: all apps');
    ok(v.errors.length === 4 && v.errors[0].text === 'The tyre pressures could not be read' && v.errors[0].when === '2 min ago', 'health: the newest error first, how long ago (' + (v.errors[0] && v.errors[0].when) + ')');
    ok(v.hidden === 14, 'health: BMW\'s harmless messages counted, not listed (' + v.hidden + ')');
    const r = new Recorder(1600, 520);
    t += HS.SAMPLE_MS;
    const tg = sh.draw(r, { bg: '#000000', text: '#ffffff', dim: '#888888', warn: '#ffb020', crit: '#eb1e3c', accent: '#2f9bff', sel: '#2f9bff' });
    v = sh.view();
    ok(v.cards[0].big === '62%' && v.cards[0].small === '4 cores, load 6.75', 'health: the processor over the last seconds');
    ok(v.cards[2].small === 'processor 17% of one core', 'health: 230i\'s processor');
    ok(tg.length === 1 && tg[0].act() === 'close' && tg[0].y + tg[0].h <= 520 + 8, 'health: one target, Back, on the page');
    const before = n, readsBefore = reads;
    for (let i = 0; i < 30; i++) sh.draw(r, { bg: '#000000', text: '#ffffff', dim: '#888888', warn: '#ffb020', accent: '#2f9bff' });
    ok(n === before && reads === readsBefore, 'health: drawn 30 times a second, read only every ' + HS.SAMPLE_MS + ' ms');
    t += HS.LOG_MS;
    sh.draw(r, { bg: '#000000', text: '#ffffff', dim: '#888888', warn: '#ffb020', accent: '#2f9bff' });
    ok(reads === readsBefore + 1 && n === before + 1, 'health: read again after a while');
    ok(HS.ago('2027-01-01', '21:37:00', T0 + 30 * 1000) === 'just now' && HS.ago('2027-01-01', '21:37:00', T0 + 3 * 3600 * 1000 + 600000) === '3 h 10 min ago'
        && HS.ago('2027-01-01', '21:37:00', T0 + 2 * 86400 * 1000) === '2 days ago' && HS.ago('2027-01-01', '21:37:00', T0 - 3600 * 1000) === '21:37:00', 'health: how long ago');
    // the real reads (mc_stats.js sample, the log file), on this computer's /proc
    const real = HS.healthSheet({ file });
    const rv = real.view();
    ok(rv.cards.length === 4 && rv.errors.length === 4, 'health: the real reads give the page');
    const none = HS.healthSheet({ file: path.join(dir, 'missing.log'), proc: path.join(dir, 'noproc') }).view();
    ok(none.errors.length === 0 && none.cards[1].big === '--', 'health: nothing to read, no error');
}

console.log((fails ? 'FAILED ' : 'ok ') + (checks - fails) + '/' + checks + ' checks (health, short QR log)');
process.exit(fails ? 1 : 0);
