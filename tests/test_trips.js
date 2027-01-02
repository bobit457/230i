'use strict';
// 230i 1.1.11: Settings > Trip summary (mc_trips.js), the Exterior run's numbers for the log (mc_exterior.js seqStats),
// when a page is drawn (mc_model.js nextDraw) and the kit's quiet INVALID_UUID (kit/runtime/mgu.js, 230i's change).
//   node tests/test_trips.js
const path = require('path');
const fs = require('fs');
const os = require('os');
const Module = require('module');
const APP = path.join(__dirname, '..', 'apps', 'm230i_cabin');
const KIT = path.join(__dirname, '..', 'kit', 'runtime');
const load = Module._load;
Module._load = function (req, parent, isMain) {             // the app's ./kit/* is kit/runtime/* in the repo
    if (req.startsWith('./kit/')) return load.call(this, path.join(KIT, req.slice(6)), parent, isMain);
    return load.call(this, req, parent, isMain);
};
const T = require(path.join(APP, 'mc_trips'));
const M = require(path.join(APP, 'mc_model'));
const X = require(path.join(APP, 'mc_exterior'));
const { Recorder } = require(path.join(KIT, 'record'));

let fails = 0, checks = 0;
const ok = (c, msg) => { checks++; if (!c) { fails++; console.log('FAIL ' + msg); } else if (process.env.VERBOSE) console.log('PASS ' + msg); };
const MIN = 60000;

// ---- a drive: Comfort, then Sport Plus with the flap open, then the car off ----
{
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'trips-'));
    let t = Date.UTC(2027, 0, 2, 1, 0, 0), writes = 0;
    const logs = [];
    const realWrite = fs.writeFileSync;
    fs.writeFileSync = function (f) { if (String(f).indexOf(T.FILE) >= 0) writes++; return realWrite.apply(fs, arguments); };
    const tr = T.trips({ dataDir: dir, now: () => t, log: { info: (s) => logs.push(s), warn: (s) => logs.push('WARN ' + s) },
        drive: () => ({ at: Date.UTC(2027, 0, 2, 1, 0, 0), s: { km: 16.09, vMax: 161 } }) });
    tr.mode('comfort');
    tr.state(5);
    ok(tr.current() === null, 'trips: someone in the car, the ignition off: no drive yet');
    tr.state(8);
    ok(!!tr.current() && /a drive started in Comfort/.test(logs.join('\n')), 'trips: ready to drive starts one, in the mode heard before');
    tr.state(10);
    t += 10 * MIN; tr.mode('sportPlus');
    tr.flap({ armed: true, flap: 'OPEN' });
    t += 5 * MIN; tr.flap({ armed: true, flap: 'OPEN' });      // the hold's resend: no new opening
    t += 5 * MIN; tr.flap({ armed: true, flap: 'CLOSED' });
    tr.flap({ armed: false, flap: 'OPEN' });                  // switched off: not counted
    tr.flap({ armed: true, simulated: true, flap: 'OPEN' });  // simulated: not counted
    t += 10 * MIN;
    const c = tr.current();
    ok(c.ms === 30 * MIN && c.modes.comfort === 10 * MIN && c.modes.sportPlus === 20 * MIN, 'trips: the time in each mode, as it runs');
    ok(c.opens === 1 && c.openMs === 10 * MIN, 'trips: the flap opened once, open 10 min');
    ok(writes === 0, 'trips: nothing written while the drive runs');
    tr.state(12);
    ok(writes === 1, 'trips: written once, when the drive ends');
    const L = tr.list();
    ok(L.length === 1 && L[0].km === 16.09 && L[0].vMax === 161 && tr.current() === null, 'trips: kept, with the drive log\'s distance and top speed');
    const lines = T.lines(L[0], 'us');
    ok(lines[1] === '30 min, 10.0 mi, top 100 mph', 'trips: time, distance, top speed in miles (' + lines[1] + ')');
    ok(lines[2] === 'Modes: Sport Plus 67%, Comfort 33%', 'trips: the modes, most first (' + lines[2] + ')');
    ok(lines[3] === 'Exhaust: opened 1 time, open 10 min', 'trips: the flap (' + lines[3] + ')');
    ok(T.lines(L[0], 'metric')[1] === '30 min, 16.1 km, top 161 km/h', 'trips: metric');
    ok(/trip: 30 min, most in Sport Plus, flap opened 1 time, open 10 min/.test(logs.join('\n')), 'trips: one line in the log');
    // a new start reads the file; a drive under a minute is not kept; the head unit shutting down keeps one as it stands
    const tr2 = T.trips({ dataDir: dir, now: () => t, log: { info() {}, warn() {} } });
    ok(tr2.list().length === 1, 'trips: read back at the next start');
    tr2.state(10); t += 30000; tr2.state(12);
    ok(tr2.list().length === 1, 'trips: under a minute, not kept');
    tr2.state(10); t += 3 * MIN; tr2.end();
    ok(tr2.list().length === 2 && tr2.list()[0].ms === 3 * MIN && tr2.list()[0].km === null, 'trips: the head unit off mid-drive: kept as it stands');
    for (let i = 0; i < 30; i++) { tr2.state(10); t += 2 * MIN; tr2.state(12); }
    ok(tr2.list().length === T.KEEP, 'trips: the newest ' + T.KEEP + ' kept');
    fs.writeFileSync = realWrite;
    ok(T.dur(45000) === '45 s' && T.dur(12 * MIN) === '12 min' && T.dur(64 * MIN) === '1 h 04 min', 'trips: durations');
    // the page: a card a drive, Back closes it
    const sh = T.tripSheet(tr2, { units: () => 'us' });
    const r = new Recorder(1600, 520);
    const tg = sh.draw(r, { bg: '#000000', text: '#ffffff', dim: '#888888', warn: '#ffb020', crit: '#eb1e3c', accent: '#2f9bff', sel: '#2f9bff' });
    ok(sh.title === 'Trip summary' && tg.length === 1 && tg[0].act() === 'close' && tg[0].y + tg[0].h <= 520 + 8, 'trips page: one target, Back, on the page');
    ok(sh.press() === 'close' && sh.back() === 'close', 'trips page: Back closes it');
    const empty = T.tripSheet(T.trips({ now: () => t }), {});
    ok(empty.draw(new Recorder(1600, 520), { bg: '#000000', text: '#ffffff', dim: '#888888' }).length === 1, 'trips page: no drives yet draws');
}

// ---- when a page is drawn: the Drive page 30 a second while moving, idle pages looked at less often ----
{
    const base = { now: 10000, drawnAt: 9990, pokedAt: 0, pokedMs: 5600, dirty: false, speed: 0, fps: '30', moves: false, wide: false, carMs: 500, moveMs: 250, extMs: 100 };
    const nd = (o) => M.nextDraw(Object.assign({}, base, o));
    ok(nd({ page: M.P.drive, speed: 0 }) === true, 'draw: Drive parked, every frame (unchanged frames are not sent)');
    ok(nd({ page: M.P.drive, speed: null }) === true, 'draw: Drive with no speed reading, every frame');
    ok(nd({ page: M.P.drive, speed: 80 }) === 23, 'draw: Drive moving, the next in 33 ms (' + nd({ page: M.P.drive, speed: 80 }) + ')');
    ok(nd({ page: M.P.drive, speed: 80, drawnAt: 9960 }) === true, 'draw: Drive moving, 33 ms on: draw');
    ok(nd({ page: M.P.drive, speed: 80, fps: '60' }) === true, 'draw: Drive moving, setting 60 fps: every frame');
    ok(nd({ page: M.P.home, speed: 80, now: 10000, pokedAt: 8000 }) === true, 'draw: after a touch, every frame');
    ok(nd({ page: M.P.home }) === M.IDLE_LOOK_MS, 'draw: Home with nothing new, looked at again in ' + M.IDLE_LOOK_MS + ' ms');
    ok(nd({ page: M.P.home, dirty: true }) === true && nd({ page: M.P.home, wide: true }) === true, 'draw: Home changed: at once');
    ok(nd({ page: M.P.car, drawnAt: 9000 }) === true && nd({ page: M.P.car, drawnAt: 9800 }) === 50, 'draw: Car twice a second');
    ok(nd({ page: M.P.exterior, drawnAt: 9950 }) === 50 && nd({ page: M.P.exterior, drawnAt: 9890 }) === true, 'draw: Exterior 10 a second');
    ok(nd({ page: M.P.light, moves: true, drawnAt: 9700 }) === true && nd({ page: M.P.light, moves: false }) === 50, 'draw: Light, a moving effect 4 a second');
}

// ---- the Exterior run's summary line for the QR log ----
{
    const st = X.seqStats(200, [['parkL', 'indL'], [], ['parkR', 'indR'], []]);
    let t = 0;
    for (let b = 0; b < 4; b++) {
        st.beatAt(t);
        if (b % 2 === 0) { st.answer(b ? 'parkR' : 'parkL', true, 180); st.answer(b ? 'indR' : 'indL', b ? 'NRC 31' : true, 210); }
        t += 200 + b * 10;
    }
    st.again('indL');
    const line = st.line(900);
    ok(/^0\.9 s, 4 beats \(200 ms each: 200 to 220 ms \(210 on average\)\), 4 requests 180 to 210 ms \(195 on average\), 1 asked again; /.test(line), 'exterior: the run\'s numbers (' + line + ')');
    ok(/parkL 1 ok; indL 1 ok; parkR 1 ok; indR 0 ok, 1 NRC 31/.test(line), 'exterior: each light\'s answers');
    ok(X.seqStats(200, []).line(0) === '0 s, 0 beats (200 ms each: none), 0 requests none, 0 asked again; no lights', 'exterior: a run that never started');
}

// ---- the kit's open entry: an INVALID_UUID as the HMI opens the screen itself is looked at again, quietly ----
{
    const src = fs.readFileSync(path.join(KIT, 'mgu.js'), 'utf8');
    ok(/tries === undefined && \/INVALID_UUID\/\.test\(.*\{ quietly = true; return; \} \/\/ \(230i/.test(src), 'kit: INVALID_UUID at the first try is not logged as an error (230i\'s marked change)');
    ok(/if \(quietly\) setTimeout\(\(\) => \{ if \(ui\.isVisible\(mainName\) === true\) log\.info\(/.test(src) && /else openEntry\(uuid, 2\); \}, 800\); \/\/ \(230i/.test(src), 'kit: the screen showing 0.8 s on ends it, else it is asked twice more');
    ok(/else log\.error\('open entry state', e\);/.test(src), 'kit: any other refusal is still an error in the log');
}

console.log((fails ? 'FAILED ' : 'ok ') + (checks - fails) + '/' + checks + ' checks (trip summary, drawing, exterior log, open entry)');
process.exit(fails ? 1 : 0);
