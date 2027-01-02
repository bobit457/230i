'use strict';
/**
 * mc_trips.js - Settings > Trip summary (230i 1.1.11): each drive in a few lines, for Bo to look back on.
 *
 * Nothing is polled and nothing is asked of the car: mc_bg.js and main.js tell it what they already hear, as it happens,
 * and it notes it in memory. It writes its file once, when the drive ends (and once more if the head unit shuts down
 * during one), so the eMMC sees one small write a drive.
 *
 *   A drive   from the car ready to drive (vehicle state 8 or 10) until it opens off (12, or 5 and under)
 *   Its lines the time from start to end, the time in each driving mode (and which one it spent most in), how often the
 *             exhaust flap was opened and how long it was open, and the drive's distance and top speed (the Trips
 *             page's own drive log, read once at the end)
 *
 *   const t = trips({ dataDir, log, now, drive: () => bg.drives.drives()[0] })
 *   t.state(n)       the car's vehicle state (mc_bg.js)      t.mode(name)   the driving mode (ambient.js mode())
 *   t.flap(view)     the flap as the Exhaust page shows it (mc_exhaust.js view(), armed only)
 *   t.end(why)       the head unit shutting down: a drive under way is kept as it stands
 *   t.list()         the drives kept, newest first (KEEP)          t.current()  the one under way, or null
 *   tripSheet(t, opts)   the Settings page;  lines(trip, units) -> its text (tests/test_trips.js)
 */
const fs = require('fs');
const path = require('path');

const FILE = 'trip_summary.json';
const KEEP = 20;                   // drives kept
const SHORT_MS = 60000;            // a drive under a minute is not kept (a start and stop in the driveway)
const READY = [8, 10], OFF = 12;
const { MODE_NAMES } = require('./mc_model');   // Sport, Sport Plus, Comfort, Eco Pro ...
const nameOf = (m) => MODE_NAMES[m] || (m ? String(m).charAt(0).toUpperCase() + String(m).slice(1) : 'Not known');

/** "1 h 04 min", "12 min", "45 s" */
function dur(ms) {
    const s = Math.round((ms || 0) / 1000);
    if (s < 60) return s + ' s';
    const m = Math.round(s / 60);
    if (m < 60) return m + ' min';
    return Math.floor(m / 60) + ' h ' + ('0' + (m % 60)).slice(-2) + ' min';
}

function trips(o) {
    const opts = o || {}, now = opts.now || Date.now, log = opts.log || { info() {}, warn() {} };
    const file = opts.dataDir ? path.join(opts.dataDir, FILE) : null;
    let kept = [];
    try { kept = file ? JSON.parse(fs.readFileSync(file, 'utf8')) : []; } catch (e) { kept = []; }
    if (!Array.isArray(kept)) kept = [];
    let cur = null, mode = null, flapOpen = false;

    const close = (t) => {
        if (!cur) return;
        if (cur.modeAt !== null && cur.modeNow) cur.modes[cur.modeNow] = (cur.modes[cur.modeNow] || 0) + (t - cur.modeAt);
        cur.modeAt = t;
        if (cur.openAt !== null) { cur.openMs += t - cur.openAt; cur.openAt = t; }
    };
    function begin(t) {
        cur = { at: t, ms: 0, modes: {}, modeNow: mode, modeAt: mode ? t : null, opens: 0, openMs: 0, openAt: flapOpen ? t : null, km: null, vMax: null };
        log.info('trip: a drive started' + (mode ? ' in ' + nameOf(mode) : ''));
    }
    function finish(t, why) {
        if (!cur) return;
        close(t);
        const d = cur;
        cur = null;
        d.ms = t - d.at;
        try {
            const drive = opts.drive && opts.drive();
            if (drive && drive.s && drive.at >= d.at - 120000) { d.km = typeof drive.s.km === 'number' ? drive.s.km : null; d.vMax = typeof drive.s.vMax === 'number' ? drive.s.vMax : null; }
        } catch (e) { /* the drive log has none */ }
        delete d.modeNow; delete d.modeAt; delete d.openAt;
        if (d.ms < SHORT_MS) { log.info('trip: ' + dur(d.ms) + ', too short to keep'); return; }
        const top = topMode(d);
        kept.unshift(d);
        kept = kept.slice(0, KEEP);
        log.info('trip: ' + dur(d.ms) + (top ? ', most in ' + nameOf(top) : '') + ', flap opened ' + d.opens + (d.opens === 1 ? ' time' : ' times') + ', open ' + dur(d.openMs) + ' (' + why + ')');
        if (file) { try { fs.writeFileSync(file, JSON.stringify(kept)); } catch (e) { log.warn('trip summary: ' + ((e && e.message) || e)); } }
    }
    return {
        state(n) {
            const t = now();
            if (READY.indexOf(n) >= 0) { if (!cur) begin(t); }
            else if (cur && (n === OFF || n <= 5)) finish(t, 'the car switched off');
        },
        mode(m) {
            if (!m || m === mode) return;
            const t = now();
            close(t);
            mode = m;
            if (cur) { cur.modeNow = m; cur.modeAt = t; }
        },
        flap(v) {
            if (!v || !v.armed || v.simulated) return;
            const t = now(), open = v.flap === 'OPEN';
            if (open === flapOpen) return;
            close(t); flapOpen = open;
            if (cur) { cur.openAt = open ? t : null; if (open) cur.opens++; }
        },
        end(why) { finish(now(), why || 'the head unit shut down'); },
        list: () => kept.slice(),
        current() {
            if (!cur) return null;
            const t = now(), c = JSON.parse(JSON.stringify(cur));
            c.ms = t - c.at;
            if (cur.modeNow && cur.modeAt !== null) c.modes[cur.modeNow] = (c.modes[cur.modeNow] || 0) + (t - cur.modeAt);
            if (cur.openAt !== null) c.openMs += t - cur.openAt;
            try {
                const drive = opts.drive && opts.drive();
                if (drive && drive.s && drive.at >= c.at - 120000) { c.km = typeof drive.s.km === 'number' ? drive.s.km : null; c.vMax = typeof drive.s.vMax === 'number' ? drive.s.vMax : null; }
            } catch (e) { /* the drive log has none */ }
            delete c.modeNow; delete c.modeAt; delete c.openAt;
            return c;
        },
    };
}

/** The driving mode a drive spent most time in, or null. */
function topMode(d) {
    let best = null;
    Object.keys(d.modes || {}).forEach((m) => { if (!best || d.modes[m] > d.modes[best]) best = m; });
    return best;
}

/** A drive's lines for the page: [heading, time and distance, modes, flap]. units 'us' | 'metric'. */
function lines(d, units) {
    const when = new Date(d.at), day = (when.getMonth() + 1) + '/' + when.getDate() + ' ' + when.getHours() + ':' + ('0' + when.getMinutes()).slice(-2);
    const mi = units !== 'metric', km = typeof d.km === 'number' ? (mi ? d.km / 1.609344 : d.km) : null, top = typeof d.vMax === 'number' ? (mi ? d.vMax / 1.609344 : d.vMax) : null;
    const total = Object.keys(d.modes || {}).reduce((n, m) => n + d.modes[m], 0);
    const modes = Object.keys(d.modes || {}).filter((m) => total && d.modes[m] * 100 / total >= 0.5).sort((a, b) => d.modes[b] - d.modes[a])
        .map((m) => nameOf(m) + ' ' + Math.round(d.modes[m] * 100 / total) + '%');
    return [
        day + (d.live ? '  (this drive)' : ''),
        dur(d.ms) + (km !== null ? ', ' + km.toFixed(1) + (mi ? ' mi' : ' km') : '') + (top !== null ? ', top ' + Math.round(top) + (mi ? ' mph' : ' km/h') : ''),
        modes.length ? 'Modes: ' + modes.slice(0, 3).join(', ') : 'Modes: none heard',
        'Exhaust: ' + (d.opens || d.openMs ? 'opened ' + d.opens + (d.opens === 1 ? ' time' : ' times') + ', open ' + dur(d.openMs) : 'not opened'),
    ];
}

/** Settings > Trip summary: this drive (if one runs) and the ones before it, a card each. */
function tripSheet(t, opts) {
    const o = opts || {}, units = o.units || (() => 'us');
    return {
        title: 'Trip summary',
        draw(r, th) {
            const { pill, TOP } = require('./kit/sheet'), { withAlpha } = require('./kit/canvas');
            r.clear(th.bg);
            const top = TOP + 6, bottom = 512 + (r.extra || 0) - 8;
            r.text('Trip summary', 40, top + 34, 34, th.text, { font: 'bold' });
            r.text('Each drive: modes, the exhaust flap, time and distance. Saved once at the end of a drive.', 40, top + 66, 20, th.dim);
            const cur = t.current(), list = (cur ? [Object.assign(cur, { live: true })] : []).concat(t.list()).slice(0, 6);
            const cw = 490, ch = 150, gx = 20, gy = 14, y0 = top + 86;
            if (!list.length) r.text('No drives yet: the first shows here once it ends.', 40, y0 + 40, 22, th.dim);
            list.forEach((d, i) => {
                const x = 40 + (i % 3) * (cw + gx), y = y0 + Math.floor(i / 3) * (ch + gy), L = lines(d, units());
                if (y + ch > bottom - 60) return;
                r.roundRect(x, y, cw, ch, 16, withAlpha('#ffffff', 0.06));
                r.strokeRoundRect(x, y, cw, ch, 16, 1.5, withAlpha(d.live ? '#eb1e3c' : '#2f9bff', 0.45));
                r.text(L[0], x + 20, y + 32, 20, d.live ? th.text : th.dim, { font: 'bold' });
                L.slice(1).forEach((s, k) => {
                    let txt = s;
                    while (txt.length > 4 && r.textWidth(txt, 20) > cw - 40) txt = txt.slice(0, -4) + '...';
                    r.text(txt, x + 20, y + 66 + k * 28, 20, th.text);
                });
            });
            const by = bottom - 50;
            pill(r, th, 40, by, 2 * cw + gx, 50, 'Back', true);
            return [{ x: 40, y: by - 6, w: 2 * cw + gx, h: 62, act: () => 'close' }];
        },
        move() {},
        press() { return 'close'; },
        back() { return 'close'; },
        top() { return true; },
    };
}

module.exports = { trips, tripSheet, lines, topMode, dur, nameOf, FILE, KEEP, SHORT_MS };
