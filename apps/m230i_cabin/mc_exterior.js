'use strict';
/**
 * mc_exterior.js - the Exterior page's light sequencer: Ambient config's Sequencer (cauliflowermossgrape/idrive7-apps,
 * apps/ambient_config, from Exterior Lights by Paget96, MIT), wired for 230i.
 *
 * Ambient config's own files do the work, copied unchanged (see NOTICE):
 *   lamps.js, strobe.js  the only modules that send anything: the body controller's own light functions
 *                        (LEUCHTEN_FUNKTION, 22 D542 to find them, 2E D542 00 <light> <time> to flash one). The body
 *                        controller lights a lamp for at most 150 ms and switches it off by itself, so nothing stays on
 *                        if the app stops. 30 s at most a press, then a rest, and at most 2 minutes in any 10.
 *   presets.js           the 16-beat grid's helpers and its effects
 * 230i uses only the sequence: no high beam strobe, light show, flasher lever or Stealth.
 *
 * Made for the G42 230i, not the 3 Series: the page (mc_extview.js) draws a 230i coupe from above with the G42's own
 * lamps (US tail lights: the turn signal in the red lamp), the six starting sequences use the G42's lights, and
 * "Check my lights" flashes each of the body controller's 11 light functions once, parked, and keeps the ones this car
 * takes: from then on the grid shows only those, and no other is ever sent. Before the check the grid shows the lights
 * every G42 has (no fog lights).
 *
 * Nothing goes to the car until the driver switches it on here (setting extArm, off by default, a second press
 * confirms). While off no diagnostic link is opened, not even a read. Once on, the body controller is looked for
 * (reads only). A sequence then plays only while every check below holds, asked again before every flash:
 *   switched on, nobody pressed Stop all, someone in the car, this page on the screen, and the car in P at a
 *   standstill, read live from the car (the gear's own Park and the raw road speed 0, as the Home page's photo album
 *   reads them; a reading older than 1.5 s counts as none). The ambient light's own writes wait while a sequence runs.
 *
 * Stalk start (setting extLever, off until switched on on the page; Ambient config's lever.js, unchanged): 2 or 3 quick
 * pulls of the headlight flasher (extLeverPulls) play the sequence picked last, and the flasher held 2 s stops it. It
 * only reads the car's flasher status (Vehicle2 statusLightStatus, 10 times a second while it is switched on): the
 * stalk, its high beam and its turn signals do what they always do. The same checks hold as for Play, but the page
 * needn't be open; pulls while driving start nothing (the log says why).
 *
 *   const x = exteriorLights(ctx, car, bg, changed, { shown: () => bool })
 *   x.armed()  x.setArmed(on)  x.view()  x.play()  x.stop()  x.pick(i)  x.toggle(beat, light)  x.clear()  x.effect()
 *   x.beatLen()   (a slot tapped or cleared is yours: named Mine 1 to 6, kept in the data folder)
 *   drawExterior(cv, t, x, G)   the page
 */
const path = require('path');
const fs = require('fs');
const { SPEED, GEAR, parse } = require('./cluster_park_signals');
const { Diag } = require('./kit/diag');
const { Lamps } = require('./lamps');
const Presets = require('./presets');   // the grid's helpers and effects (230i has its own starting sequences, below)
const { drawExteriorPage } = require('./mc_extview');
const { Lever, Beams, leverLog, pullsOf } = require('./lever');

const PARK_FIELDS = ['DataPowerTrain2', 'statusGearboxDrive'];
const FRESH_MS = 1500;              // a Park or speed reading counts this long
const CHECK_MS = 250;               // how often the car is asked while the page shows
const BEAT_MS = [200, 250, 300, 400, 500];
const PRESETS_FILE = 'exterior_presets.json';
const LIGHTS_FILE = 'exterior_lights.json';     // what Check my lights found: { at, took: [fn], refused: { fn: why } }
const FLASH_MS = 150;               // the lights of a beat lit together this long, then dark together
const REQ_MS = 200;                 // one request on the head unit's link, until measured
const MAX_TICKS = 60;               // the longest any light is lit for a beat: 600 ms (the body controller's own timer)
/** The time (10 ms steps) for a beat's light with `after` requests still to send after it: lit until the last one's flash ends. */
const unisonTicks = (after, req) => Math.max(3, Math.min(MAX_TICKS, Math.round((FLASH_MS + after * req) / 10)));
const PLAY_MS = 30000;              // one press: at most 30 s (lamps.js's, strobe.js MAX_MS)
const AT_START_MS = 25000;          // switched on when the app starts: the body controller looked for this long after (1.1.8)
const CHECK_FLASH = 15;             // a light's flash in the check: 150 ms (10 ms steps), as long as a beat's
const CHECK_GAP_MS = 700;           // from one light to the next, so each can be seen
// every light function the body controller has (strobe.js F), in the grid's order
const ALL = [['high', 'High beam'], ['cornL', 'Cornering left'], ['cornR', 'Cornering right'], ['fog', 'Front fog'],
    ['indL', 'Turn left'], ['indR', 'Turn right'], ['parkL', 'Parking left'], ['parkR', 'Parking right'],
    ['brake', 'Brake'], ['reverse', 'Reverse'], ['rearFog', 'Rear fog']];
// the lights every G42 has, until Check my lights has asked the car (the fog lights are left out: not every 230i has them)
const G42 = ['high', 'cornL', 'cornR', 'indL', 'indR', 'parkL', 'parkR', 'brake', 'reverse'];
const mk = (f) => Array.from({ length: 16 }, (_, i) => f(i));
// the six starting sequences, on the G42's lights
const G42_DEFAULTS = [
    { name: '230i Welcome', beatMs: 250, beats: mk((i) => [['parkL', 'parkR'], ['cornL', 'cornR'], ['high'], ['brake'], ['reverse'], ['high', 'brake']][Math.min(5, Math.floor(i / 3))]) },
    // Bo's: every light of the left side but the headlights' beams flashes twice in unison, then the right's, round and
    // round: the side's parking light (the ring in the headlight and the tail light) and its turn signal (front, mirror,
    // rear). The cornering light is in the headlight, left out; brake, reverse and the fog lights aren't one side's.
    { name: 'Double flash', beatMs: 200, beats: mk((i) => (i % 2 ? [] : Math.floor(i / 4) % 2 ? ['parkR', 'indR'] : ['parkL', 'indL'])) },
    { name: 'M Pulse', beatMs: 250, beats: mk((i) => (i % 4 === 0 ? ['high', 'brake'] : i % 4 === 2 ? ['parkL', 'parkR'] : [])) },
    { name: 'Rear L', beatMs: 300, beats: mk((i) => (i % 2 ? ['reverse'] : ['brake'])) },
    { name: 'Sweep', beatMs: 200, beats: mk((i) => [['indL'], ['parkL'], ['cornL'], ['high'], ['cornR'], ['parkR'], ['indR'], ['parkR'], ['cornR'], ['high'], ['cornL'], ['parkL']][i % 12]) },
    { name: 'Hazard', beatMs: 400, beats: mk((i) => (i % 2 ? [] : ['indL', 'indR'])) },
];

/** The car in P at a standstill, read live: { ok, why }. Pure, for the tests: d is car.data(), r the readings. */
function parkedNow(d, r, now) {
    if (!d || d.demo !== false) return { ok: false, why: 'No live data from the car' };
    if (!r || !r.speed || !r.park || now - r.speed.at > FRESH_MS || now - r.park.at > FRESH_MS) return { ok: false, why: 'Reading the gear and speed...' };
    if (r.speed.value !== 0 || d.speed !== 0) return { ok: false, why: 'Only with the car standing still' };
    if (r.park.value !== 'P' || (d.stage && d.stage !== 'P')) return { ok: false, why: 'Put the car in P first' };
    return { ok: true, why: null };
}

/** A note of the lamps (lamps.js / strobe.js) in a line that fits the page. */
function shortNote(note) {
    const s = String(note || '');
    if (!s) return null;
    if (/refused the diagnostic session/.test(s)) return 'Sequence: the body controller said no';
    if (/refused \(/.test(s)) return 'Sequence stopped: the car refused a light';
    if (/rest/.test(s)) return 'Resting: ' + s.replace(/^.*?(the lights|rest)/, '$1').slice(0, 38);
    return s.length > 48 ? s.slice(0, 47) + '.' : s;
}

const FIRST_BEATS_LOGGED = 4;       // the first beats each in the log in full (1.1.11); the rest in the run's summary
const hexs = (a) => (a || []).map((x) => ('0' + (x & 255).toString(16).toUpperCase()).slice(-2)).join(' ');
const hex2 = (n) => (typeof n === 'number' ? hexs([n]) : String(n));

/**
 * A sequence's numbers for the log (1.1.11): each light's answers, the requests' times, the beats' real lengths.
 * line(ms) -> "12 s, 48 beats (200 ms each: 196 to 231 ms, 203 on average), 96 requests 150 to 240 ms (190 on average),
 * 2 asked again; parkL 24 ok, indL 24 ok ..."
 */
function seqStats(beatMs, seq) {
    const lights = {};
    (seq || []).forEach((b) => (b || []).forEach((fn) => { lights[fn] = lights[fn] || { ok: 0, no: {} }; }));
    const req = [], gaps = [];
    let lastBeat = null, again = 0;
    const range = (a) => (a.length ? Math.min.apply(null, a) + ' to ' + Math.max.apply(null, a) + ' ms (' + Math.round(a.reduce((x, y) => x + y, 0) / a.length) + ' on average)' : 'none');
    return {
        lights,
        beatAt(t) { if (lastBeat !== null) gaps.push(t - lastBeat); lastBeat = t; },
        again() { again++; },
        answer(fn, res, ms) {
            const l = lights[fn] || (lights[fn] = { ok: 0, no: {} });
            if (res === true) l.ok++; else l.no[res] = (l.no[res] || 0) + 1;
            req.push(ms);
        },
        line(ms) {
            const each = Object.keys(lights).map((fn) => {
                const l = lights[fn], no = Object.keys(l.no).map((k) => l.no[k] + ' ' + k);
                return fn + ' ' + l.ok + ' ok' + (no.length ? ', ' + no.join(', ') : '');
            });
            return Math.round(ms / 100) / 10 + ' s, ' + (gaps.length + (lastBeat !== null ? 1 : 0)) + ' beats (' + beatMs + ' ms each: ' + range(gaps)
                + '), ' + req.length + ' requests ' + range(req) + ', ' + again + ' asked again; ' + (each.join('; ') || 'no lights');
        },
    };
}

function exteriorLights(ctx, car, bg, changed, opts) {
    const { settings, log } = ctx;
    const o = opts || {};
    const now = o.now || Date.now;
    const every = o.setInterval || setInterval;
    const later = o.setTimeout || setTimeout;
    const atStartMs = o.atStartMs != null ? o.atStartMs : AT_START_MS;
    const P = Presets;
    const repaint = () => { if (changed) changed(); };
    const armed = () => settings.get('extArm') === 'on';
    let reqMs = REQ_MS;              // how long one request takes on the link now (measured as a sequence plays)
    let byStalk = false;             // a run started with the stalk: the page needn't be on the screen
    let panicked = false, lamps = null, starting = null, finding = false, slot = 0, readings = { speed: null, park: null }, asking = false;

    // ---- the six sequences, kept in the data folder ----
    const file = ctx.dataDir ? path.join(ctx.dataDir, PRESETS_FILE) : null;
    let kept = [];
    try { kept = file ? JSON.parse(fs.readFileSync(file, 'utf8')) : []; } catch (e) { kept = []; }
    const presets = G42_DEFAULTS.map((d, i) => P.clean(Array.isArray(kept) ? kept[i] : null, d));
    const save = () => { if (file) P.save(file, presets); };
    // the lights this car takes (Check my lights), kept in the data folder
    const lightsFile = ctx.dataDir ? path.join(ctx.dataDir, LIGHTS_FILE) : null;
    let learned = null;
    try { learned = lightsFile ? JSON.parse(fs.readFileSync(lightsFile, 'utf8')) : null; } catch (e) { learned = null; }
    if (!learned || !Array.isArray(learned.took)) learned = null;
    const rows = () => ALL.filter((l) => (learned ? learned.took.indexOf(l[0]) >= 0 : G42.indexOf(l[0]) >= 0));
    const usable = () => rows().map((l) => l[0]);
    let checking = null;            // { at: index, name, took: [], refused: {} } while Check my lights runs
    // a slot you changed by hand is yours: named "Mine" and its number (Effect names it after the effect again)
    const mine = () => { presets[slot].name = 'Mine ' + (slot + 1); };

    // ---- the car in P at a standstill: live readings, as the photo album takes them ----
    function proxy(iface) {
        const s = car.subs && car.subs[iface] && car.subs[iface].sub;
        return s && s.available === true && s.proxy ? s.proxy : null;
    }
    function getter(iface, field) {
        const p = proxy(iface);
        try {
            const cfg = ctx.signals.loadConfig(iface);
            if (p && typeof p.getValue === 'function' && cfg.fields && cfg.fields[field] && cfg.fields[field].getter) return p;
        } catch (e) { /* no getter for it */ }
        return null;
    }
    function latest(fields) {
        let best = null;
        for (const field of fields) {
            const e = car.parkEvidence && car.parkEvidence(field);
            if (e && Number.isFinite(e.at) && e.at <= now() && now() - e.at <= FRESH_MS && (!best || e.at > best.at)) best = e;
        }
        return best;
    }
    async function read(iface, fields) {
        for (const field of fields) {
            const p = getter(iface, field);
            if (!p) continue;
            const t = now();
            try {
                const v = await p.getValue(field, 500);
                if (now() - t <= 750 && p === proxy(iface)) return { field, value: parse(field, v), at: t };
            } catch (e) { log.info('exterior: ' + field + ' getter: ' + String((e && e.message) || e).slice(0, 80)); }
        }
        return latest(fields);
    }
    async function check() {
        if (asking) return;
        asking = true;
        try {
            const r = await Promise.all([read(SPEED, ['statusCarSpeed2']), read(GEAR, PARK_FIELDS)]);
            readings = { speed: r[0], park: r[1] };
        } catch (e) { readings = { speed: null, park: null }; } finally { asking = false; }
    }
    // a reading that says otherwise ends it at once
    if (car.onParkEvidence) {
        const before = car._parkListener;
        car.onParkEvidence((e) => {
            if (typeof before === 'function') before(e);
            if (e.field === 'statusCarSpeed2' && e.value !== 0) readings.speed = e;
            if (PARK_FIELDS.indexOf(e.field) >= 0 && e.value !== 'P') readings.park = e;
            if (lamps && lamps.running && gate('sequence')) lamps.stop();
        });
    }
    const shown = () => !o.shown || o.shown() === true;
    const ticker = every(() => {
        if (armed() && shown() && !lamps && !starting) start();      // the page opened during the start's wait: look now
        if (armed() && (shown() || (lamps && lamps.running))) check().then(() => { if (lamps && lamps.running && gate('sequence')) lamps.stop(); repaint(); });
    }, CHECK_MS);
    if (ticker && ticker.unref) ticker.unref();

    const parked = () => parkedNow(car.data(), readings, now());
    /** Why a sequence may not play now (null: it may), asked before every flash. */
    function gate() {
        if (!armed()) return 'Switched off: nothing is sent to the car';
        if (panicked) return 'Stop all is on';
        if (bg && bg.away && bg.away()) return 'Nobody in the car';
        if (!shown() && !byStalk) return 'Open the Exterior page to play';
        const p = parked();
        return p.ok ? null : p.why;
    }

    // ---- the lamps: made and looked for only once switched on ----
    function start() {
        if (starting) return starting;
        starting = (async () => {
            const diag = await new Diag(ctx.signals, log).init();
            diag.quiet = true; diag.busyLog = false;
            lamps = new Lamps({ diag, log, allowed: gate, driving: () => false,
                // the ambient light's writes wait while a sequence runs (one request at a time on the link)
                hold: (on) => { const e = bg && bg.engineOn && bg.engineOn(); return e && e.lights ? e.lights.hold('exterior', on) : Promise.resolve(); } });
            lamps.on('change', repaint);
            lamps.on('beat', repaint);
            log.info('exterior: switched on in the app, looking for the body controller (reads only)');
            await look();
            return lamps;
        })().catch((e) => { log.warn('exterior: ' + ((e && e.message) || e)); starting = null; repaint(); return null; });
        return starting;
    }
    async function look() {
        if (!lamps || finding || lamps.kind) return;
        finding = true; repaint();
        try { await lamps.find(); log.info('exterior: ' + (lamps.kind ? 'found ' + lamps.kindName : 'no lamp control found')); }
        catch (e) { log.warn('exterior find: ' + ((e && e.message) || e)); }
        finally { finding = false; repaint(); }
    }
    function play() {
        if (!lamps && !starting && armed()) start();      // pressed before the start's look-up: it goes now
        // (1.1.11) a press that plays nothing says why in the log
        const no = !lamps ? 'not ready (looking for the body controller)' : finding ? 'still looking for the body controller'
            : lamps.kind !== 'fn' ? (carWhy() || 'no light functions') : gate() || carWhy() || (lamps.running ? 'already running' : null);
        if (no) { log.info('exterior: Play: nothing played: ' + no); return Promise.resolve(null); }
        const p = presets[slot], ok = usable();
        // only the lights this car takes (or every G42 has, before the check): no other is ever sent
        const beats = p.beats.map((b) => b.filter((fn) => ok.indexOf(fn) >= 0));
        if (!beats.some((b) => b.length)) return Promise.resolve(null);
        return lamps._held(() => runSeq(beats, p.beatMs, 10)).catch((e) => log.warn('exterior: ' + e)).then(repaint);
    }

    /**
     * A sequence, in unison: the head unit's link takes one request at a time (about 200 ms each), so the lights of a
     * beat can't be switched on at the same moment. Each is lit longer by the time the requests after it take (measured
     * as it plays), so every light of a beat is lit together for the last FLASH_MS and goes dark at the same moment. The
     * body controller still switches each off by itself (at most MAX_TICKS). Otherwise as lamps.js's play: the
     * session, the checks before every flash, 30 s at most, the rest after, every used light sent with time 0 and the
     * session left at the end.
     */
    async function runSeq(seq, beatMs, loops) {
        if (lamps.running) return;
        const why = lamps._resting() || gate();
        if (why) { lamps._say('Sequence not started: ' + why, 'warn'); return; }
        lamps.running = 'sequence'; lamps._stop = false; lamps._say('Sequence starting...');
        const t0 = now(), used = {};
        let end = null, beats = 0;
        // (1.1.11) what the first car test's QR log needs: each stage, how long each request took, which lights
        // answered, and how far the beats kept to their length (a summary line at the end, the first beats in full)
        const st = seqStats(beatMs, seq);
        log.info('exterior: sequence "' + (presets[slot] && presets[slot].name) + '", ' + seq.length + ' beats of ' + beatMs + ' ms, lights '
            + Object.keys(st.lights).join(' ') + ', body controller at ' + hex2(lamps.fnAt) + ', link ' + reqMs + ' ms a request' + (byStalk ? ', by the stalk' : ''));
        try {
            const ts = now(), r = await lamps._ask(lamps.fnAt, 0x10, [0x03]);
            log.info('exterior: session 10 03 -> ' + (r ? hexs(r.slice(0, 3)) : 'no answer') + ', ' + (now() - ts) + ' ms');
            if (!r || r[0] !== 0x50) { end = ['Sequence: the body controller refused the diagnostic session', 'warn']; return; }
            lamps._say('Sequence on');
            for (let k = 0; k < loops * seq.length && !lamps._stop; k++) {
                const stopWhy = gate();
                if (stopWhy) { end = ['Sequence stopped: ' + stopWhy, 'warn']; break; }
                if (now() - t0 > PLAY_MS) { end = ['Sequence done (' + PLAY_MS / 1000 + ' s at most)', 'dim']; break; }
                const at = now(), names = (seq[k % seq.length] || []).slice();
                lamps.beat = k % seq.length; lamps.emit('beat', lamps.beat);
                st.beatAt(at);
                const said = [];
                for (let i = 0; i < names.length; i++) {
                    if (lamps._stop) break;
                    const blocked = gate();
                    if (blocked) { end = ['Sequence stopped: ' + blocked, 'warn']; break; }
                    const ticks = unisonTicks(names.length - 1 - i, reqMs);
                    const t1 = now();
                    let res = await lamps._fn(names[i], ticks);
                    // (1.1.11) a flash the busy link lost: asked once more (strobe.js asks twice), not the end of the run
                    if (res === 'no answer' && !lamps._stop && !gate()) { st.again(names[i]); res = await lamps._fn(names[i], ticks); }
                    const took = now() - t1;
                    reqMs = Math.round(reqMs * 0.7 + Math.max(20, Math.min(600, took)) * 0.3);
                    used[names[i]] = true;
                    st.answer(names[i], res, took);
                    if (k < FIRST_BEATS_LOGGED) said.push(names[i] + ' ' + (res === true ? 'ok' : res) + ' ' + took + ' ms (' + ticks * 10 + ' ms lit)');
                    if (res !== true) { end = ['Sequence stopped: refused (' + res + ')', 'warn']; break; }
                }
                if (k < FIRST_BEATS_LOGGED) log.info('exterior: beat ' + (k + 1) + ' at +' + (at - t0) + ' ms: ' + (said.length ? said.join(', ') : 'dark'));
                if (end) break;
                beats++;
                // a beat lasts its length, and at least until its lights have gone dark together
                const left = Math.max(beatMs, names.length ? FLASH_MS : 0) - (now() - at);
                if (!lamps._stop && left > 0) await lamps.sleep(left);
            }
            if (!end) end = [lamps._stop ? 'Sequence stopped' : 'Sequence done', 'dim'];
        } finally {
            for (const name of Object.keys(used)) await lamps._fn(name, 0);
            await lamps._ask(lamps.fnAt, 0x10, [0x01]);
            lamps.running = null; lamps.beat = null;
            if (beats > 0 || Object.keys(used).length) lamps._rest(t0);
            if (!end) end = ['Sequence stopped', 'warn'];
            log.info('exterior: ' + end[0] + ' after ' + beats + ' beats (link ' + reqMs + ' ms a request)');
            log.info('exterior: run ' + st.line(now() - t0));
            lamps._say(end[0], end[1]);
        }
    }

    // ---- the stalk: quick flasher pulls start the sequence, the flasher held stops it (reads only) ----
    const stalkOn = () => armed() && settings.get('extLever') === true;
    const lever = new Lever({ pulls: settings.get('extLeverPulls'), hold: 2000 });
    const beams = new Beams(), says = leverLog(log);
    let stalkWatch = null, stalkRun = false;
    async function stalkRead(on) {
        const t = now();
        if (beams.took) lever.count = 0;
        if (lamps && lamps.running) {
            stalkRun = true;
            if (lever.flashing(on, t)) { log.info('exterior: stopped with the flasher held'); lamps.stop(); }
            return;
        }
        if (stalkRun) { stalkRun = false; lever.flashEnd(t); }
        const from = lever.onAt, set = lever.beam(on, t);
        if (on === false && from !== null) says.pull(t - from, set ? lever.pulls : lever.count, lever.pulls);
        if (!set || !stalkOn()) return;
        lever.cool(t);
        await check();
        byStalk = true;
        const why = !lamps ? 'not ready' : carWhy() || (lamps.running ? 'already running' : gate());
        if (why) { byStalk = false; says.refused(why); repaint(); return; }
        log.info('exterior: started with the stalk (' + presets[slot].name + ')');
        try { await play(); } finally { byStalk = false; }
    }
    function watchStalk() {
        if (stalkWatch || !stalkOn() || !ctx.signals || !ctx.signals.watch) return;
        stalkWatch = Promise.resolve(ctx.signals.watch('de.bmw.infotainment.vehicle.Vehicle2', '1', {
            statusLightStatus: (v) => {
                const raw = v && v.statusMainBeam_headlightFlasher;
                says.value('flasher', raw);
                stalkRead(beams.flasher(raw)).catch((e) => log.warn('exterior stalk: ' + e));
            },
        }, log, { pollMs: 100 })).catch((e) => { stalkWatch = null; log.warn('exterior stalk: ' + ((e && e.message) || e)); return null; });
    }
    function unwatchStalk() {
        if (!stalkWatch) return;
        const w = stalkWatch; stalkWatch = null;
        w.then((r) => r && r.shutdown && r.shutdown()).catch(() => {});
    }
    if (settings.onChange) settings.onChange((key) => {
        if (key === 'extLeverPulls') lever.pulls = pullsOf(settings.get('extLeverPulls'));
        if (key === 'extLever' || key === 'extArm') { if (stalkOn()) watchStalk(); else unwatchStalk(); }
    });
    watchStalk();

    async function runCheck() {
        if (lamps.running) return;
        lamps.running = 'learn'; lamps._stop = false;
        const t0 = now(), took = [], refused = {}, used = [];
        checking = { at: 0, name: null, took, refused };
        let end = null;
        repaint();
        try {
            log.info('exterior: Check my lights, body controller at ' + hex2(lamps.fnAt));   // (1.1.11)
            const r = await lamps._ask(lamps.fnAt, 0x10, [0x03]);
            log.info('exterior: session 10 03 -> ' + (r ? hexs(r.slice(0, 3)) : 'no answer'));
            if (!r || r[0] !== 0x50) { end = 'Check: the body controller said no'; return; }
            for (let i = 0; i < ALL.length; i++) {
                const why = gate();
                if (lamps._stop || why) { end = 'Check stopped' + (why ? ': ' + why : ''); break; }
                const fn = ALL[i][0];
                checking.at = i; checking.name = fn; repaint();
                const t1 = now();
                let res = await lamps._fn(fn, CHECK_FLASH);
                if (res === 'no answer') res = await lamps._fn(fn, CHECK_FLASH);
                log.info('exterior: check ' + (i + 1) + ' of ' + ALL.length + ': ' + fn + ' ' + (res === true ? 'took it' : res) + ', ' + (now() - t1) + ' ms');   // (1.1.11)
                if (res === true) { took.push(fn); used.push(fn); } else refused[fn] = res;
                await lamps.sleep(CHECK_GAP_MS);
            }
        } finally {
            for (const fn of used) await lamps._fn(fn, 0);
            await lamps._ask(lamps.fnAt, 0x10, [0x01]);
            lamps.running = null; checking = null;
            lamps._rest(t0);
            if (!end) {
                learned = { at: new Date(now()).toISOString(), took, refused };
                if (lightsFile) { try { fs.writeFileSync(lightsFile, JSON.stringify(learned)); } catch (e) { log.warn('exterior: ' + e); } }
                end = 'Your car takes ' + took.length + ' of ' + ALL.length + ' lights';
            }
            log.info('exterior: ' + end + (Object.keys(refused).length ? ' (refused: ' + Object.keys(refused).map((k) => k + ' ' + refused[k]).join(', ') + ')' : ''));
            lamps._say(end, /stopped|said no/.test(end) ? 'warn' : 'dim');
        }
    }
    if (ctx.onPanic) ctx.onPanic((on) => { panicked = !!on; if (panicked && lamps) lamps.stop(); repaint(); });
    // switched on when the app starts: the body controller looked for AT_START_MS on, after the ambient light's first
    // writes, the engine unit and the light table (230i 1.1.8); switching it on, Play or the stalk look for it at once
    if (armed() && atStartMs > 0) later(() => { if (armed()) start(); }, atStartMs);
    else if (armed()) start();

    /** Why this car can't play a sequence (null: it can, or not known yet). */
    function carWhy() {
        if (!lamps || finding) return null;
        if (!lamps.kind) return lamps.unverified || 'The body controller did not answer';
        if (lamps.kind !== 'fn') return 'This car\'s body controller has no light functions';
        if (lamps.only) return 'This body controller flashes the high beam only';
        return null;
    }

    return {
        armed,
        get lamps() { return lamps; },
        get panicked() { return panicked; },
        parked,
        gate,
        /** On: after the page's confirm press. Off: a sequence stopped first, then nothing more is sent. */
        async setArmed(on) {
            if (on) { settings.set('extArm', 'on'); watchStalk(); return start(); }
            if (lamps && lamps.running) lamps.stop();
            settings.set('extArm', 'off');
            unwatchStalk();
            log.info('exterior: switched off in the app');
            repaint();
            return null;
        },
        lookAgain: () => (lamps || !armed() ? look() : start()),
        /** Stalk start on or off (its checks are Play's, the page aside). */
        setStalk(on) { settings.set('extLever', !!on); if (stalkOn()) watchStalk(); else unwatchStalk(); repaint(); },
        stalkRead: (on) => stalkRead(on),
        play: () => play(),
        stop() { if (lamps) lamps.stop(); repaint(); },
        /**
         * Check my lights: each of the 11 light functions flashed once (150 ms, 0.7 s apart), with the same checks as a
         * sequence before every flash; the ones the body controller takes are kept. Each used light is sent with time 0
         * at the end and the session left, as a sequence ends. The page says first that the lights will flash.
         */
        checkLights() {
            if (!lamps || gate() || carWhy() || lamps.running) return Promise.resolve(null);
            return lamps._held(() => runCheck()).catch((e) => log.warn('exterior check: ' + e)).then(repaint);
        },
        pick(i) { if (!(lamps && lamps.running) && presets[i]) slot = i; repaint(); },
        toggle(b, fn) { if (lamps && lamps.running) return; P.toggle(presets[slot], b, fn); mine(); save(); repaint(); },
        /** An empty grid in this slot, named yours, to make your own sequence from nothing. */
        clear() {
            if (lamps && lamps.running) return;
            presets[slot].beats = Array.from({ length: P.BEATS }, () => []);
            mine(); save(); repaint();
        },
        effect() {
            if (lamps && lamps.running) return;
            const E = P.EFFECTS, p = presets[slot], k = E.findIndex((e) => e[1] === p.name);
            P.fill(p, E[(k + 1) % E.length][0]);
            const ok = usable();
            p.beats = p.beats.map((b) => b.filter((fn) => ok.indexOf(fn) >= 0));
            save(); repaint();
        },
        beatLen() {
            if (lamps && lamps.running) return;
            const p = presets[slot];
            p.beatMs = BEAT_MS[(BEAT_MS.indexOf(p.beatMs) + 1) % BEAT_MS.length]; save(); repaint();
        },
        /** What the page shows. */
        view() {
            const p = presets[slot], playing = !!lamps && lamps.running === 'sequence';
            const chk = checking ? { at: checking.at, name: checking.name, label: (ALL[checking.at] || [])[1], n: ALL.length } : null;
            const beat = playing ? lamps.beat : Math.floor(now() / p.beatMs) % P.BEATS;
            const state = !armed() ? 'off' : !lamps || finding ? 'finding' : carWhy() ? 'cannot' : 'ready';
            return {
                presets, slot, preset: p, playing, beat, rows: rows(), learned: !!learned, checking: chk,
                lit: chk ? new Set(chk.name ? [chk.name] : []) : new Set(P.lit(p, beat === null || beat === undefined ? 0 : beat)),
                tail: settings.get('extTail') === 'row' ? 'row' : 'us',
                stalk: settings.get('extLever') === true, pulls: pullsOf(settings.get('extLeverPulls')),
                armed: armed(), state, carWhy: carWhy(), kindName: lamps && lamps.kindName,
                blocked: playing || chk ? null : !armed() ? gate() : finding || !lamps ? 'Looking for the body controller...' : carWhy() || gate(),
                note: chk ? 'Checking: ' + chk.label + ' (' + (chk.at + 1) + ' of ' + chk.n + ')' : shortNote(lamps && lamps.note), noteType: lamps && lamps.noteType,
                effectName: (P.EFFECTS.find((e) => e[1] === p.name) || [])[1],
            };
        },
    };
}

/** The Exterior page (mc_extview.js), drawn from x.view(), its presses going back to x. */
function drawExterior(cv, t, x, G, draw) { return (draw || drawExteriorPage)(cv, t, x.view(), x, G); }

module.exports = { unisonTicks, seqStats, exteriorLights, drawExterior, parkedNow, shortNote, FRESH_MS, AT_START_MS, PRESETS_FILE, LIGHTS_FILE, ALL, G42, G42_DEFAULTS };
