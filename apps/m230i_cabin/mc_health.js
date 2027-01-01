'use strict';
/**
 * mc_health.js - Settings > Health: how the head unit and 230i are doing, on one page, without sending the log.
 *
 *   Head unit   its processor (all cores together, over the last few seconds) and the memory it can still give
 *   230i        this app's own processor share (of one core) and memory
 *   All apps    how many apps the platform counts and their memory together (it stops apps past its limit)
 *   Last errors the newest warnings and errors in the log, in plain words (mc_shortlog.js plain), how long ago, and
 *               how many of BMW's usual harmless messages were left out
 *
 * A sheet (kit/sheet.js) drawn over the page while Settings is open: the kit draws it about 30 times a second, so the
 * numbers are read every SAMPLE_MS and the log every LOG_MS, not at each draw. Read-only: files under /proc, Node's own
 * counters and the app's log file (the same reads as mc_stats.js and the QR log).
 *
 *   healthSheet({ file, sample, logText, now, proc }) -> the sheet
 *   view(state) -> what the page shows, as text (tests/test_health.js)
 */
const SL = require('./mc_shortlog');

const SAMPLE_MS = 2000, LOG_MS = 5000, SHOWN = 5;
const commas = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
const pct = (n) => (n < 10 ? n.toFixed(1) : String(Math.round(n))) + '%';

/** How long ago a log time was ("hh:mm:ss" on "yyyy-mm-dd", UTC as the log keeps it). */
function ago(day, time, now) {
    const m = /^(\d\d):(\d\d):(\d\d)$/.exec(time || ''), d = /^(\d{4})-(\d\d)-(\d\d)$/.exec(day || '');
    if (!m || !d) return time || '';
    const t = Date.UTC(+d[1], +d[2] - 1, +d[3], +m[1], +m[2], +m[3]), s = Math.round((now - t) / 1000);
    if (!isFinite(s) || s < -120) return time;              // the car's clock moved: the time as it is
    if (s < 60) return 'just now';
    if (s < 3600) return Math.round(s / 60) + ' min ago';
    if (s < 86400) { const h = Math.floor(s / 3600), mm = Math.round((s % 3600) / 60); return h + ' h' + (mm ? ' ' + mm + ' min' : '') + ' ago'; }
    const n = Math.round(s / 86400);
    return n + (n === 1 ? ' day ago' : ' days ago');
}

/** What the page shows, worked out from the last sample and the log: { cards: [{ title, big, small, tone }], errors, hidden } */
function view(st, now) {
    const s = st.s || {}, measuring = !s || s.cpuSince !== 'last';
    const memLow = s.memFree !== null && s.memTotal ? s.memFree / s.memTotal < 0.1 : false;
    const cards = [
        { title: 'Head unit processor', big: measuring ? 'Measuring...' : pct(s.cpu), tone: !measuring && s.cpu >= 85 ? 'warn' : null,
            small: [s.cores ? s.cores + ' cores' : null, s.load ? 'load ' + s.load : null].filter(Boolean).join(', ') || 'No reading' },
        { title: 'Head unit memory', big: s.memFree === null ? '--' : commas(s.memFree) + ' MB free', tone: memLow ? 'warn' : null,
            small: s.memTotal ? 'of ' + commas(s.memTotal) + ' MB' : 'No reading' },
        { title: '230i', big: s.rss === null || s.rss === undefined ? '--' : commas(s.rss) + ' MB', tone: s.rss >= 140 ? 'warn' : null,
            small: s.app === null || s.app === undefined ? 'processor: measuring...' : 'processor ' + pct(s.app) + ' of one core' },
        { title: 'All apps', big: s.apps ? commas(s.appsMB) + ' MB' : '--', tone: null,
            small: s.apps ? s.apps + (s.apps === 1 ? ' app' : ' apps') + ' running together' : 'No reading' },
    ];
    const list = st.problems || [];
    const shown = list.filter((p) => !p.harmless).slice(-SHOWN).reverse()
        .map((p) => ({ text: p.text + (p.n > 1 ? ' (' + p.n + ' times)' : ''), when: ago(p.day, p.time, now), level: p.level }));
    const hidden = list.filter((p) => p.harmless).reduce((n, p) => n + p.n, 0);
    return { cards, errors: shown, hidden };
}

function healthSheet(opts) {
    const o = opts || {}, now = o.now || Date.now;
    const sample = o.sample || ((st) => require('./mc_stats').sample(st, { proc: o.proc }));
    const readLog = o.logText || (() => require('./kit/qrlog').logText(o.file));
    const st = { counters: {}, s: null, sAt: 0, problems: [], logAt: 0 };
    const refresh = (force) => {
        const t = now();
        if (force || t - st.sAt >= SAMPLE_MS) { try { st.s = sample(st.counters); } catch (e) { /* keep the last */ } st.sAt = t; }
        if (force || t - st.logAt >= LOG_MS) { try { st.problems = SL.problems(readLog()); } catch (e) { st.problems = []; } st.logAt = t; }
    };
    refresh(true);
    return {
        title: 'Health',
        draw(r, t) {
            refresh(false);
            const v = view(st, now());
            const { pill, TOP } = require('./kit/sheet'), { withAlpha } = require('./kit/canvas');
            r.clear(t.bg);
            const top = TOP + 6, bottom = 512 + (r.extra || 0) - 8;
            r.text('Health', 40, top + 34, 34, t.text, { font: 'bold' });
            r.text('Updated every 2 seconds while this page is open. Only reads.', 40, top + 66, 20, t.dim);
            // the four numbers, two by two
            const cw = 360, ch = 130, gx = 16, gy = 14, y0 = top + 86;
            v.cards.forEach((c, i) => {
                const x = 40 + (i % 2) * (cw + gx), y = y0 + Math.floor(i / 2) * (ch + gy);
                r.roundRect(x, y, cw, ch, 16, withAlpha('#ffffff', 0.06));
                r.strokeRoundRect(x, y, cw, ch, 16, 1.5, withAlpha(c.tone === 'warn' ? t.warn : '#2f9bff', 0.45));
                r.text(c.title, x + 20, y + 32, 20, t.dim);
                r.text(c.big, x + 20, y + 80, c.big.length > 12 ? 34 : 42, c.tone === 'warn' ? t.warn : t.text, { font: 'bold' });
                r.text(c.small, x + 20, y + 112, 18, t.dim);
            });
            // the last errors
            const ex = 40 + 2 * cw + gx + 32, ew = 1600 - 40 - ex;
            r.text('Last errors', ex, y0 + 26, 24, t.text, { font: 'bold' });
            if (!v.errors.length) r.text('None in the log', ex, y0 + 70, 22, t.dim);
            v.errors.forEach((e, i) => {
                const y = y0 + 52 + i * 52;
                r.circle(ex + 8, y + 12, 6, e.level === 'WARN' ? t.warn : t.crit || t.warn);
                let s = e.text;
                while (s.length > 4 && r.textWidth(s, 20) > ew - 30) s = s.slice(0, -4) + '...';
                r.text(s, ex + 26, y + 18, 20, t.text);
                r.text(e.when, ex + 26, y + 42, 16, t.dim);
            });
            r.text(v.hidden ? v.hidden + ' of BMW\u0027s usual harmless messages left out' : 'No harmless messages left out', ex, Math.min(bottom - 64, y0 + 52 + SHOWN * 52 + 14), 18, t.dim);
            // Back
            const by = Math.min(bottom - 50, y0 + 2 * ch + gy + 18);
            pill(r, t, 40, by, 2 * cw + gx, 50, 'Back', true);
            return [{ x: 40, y: by - 6, w: 2 * cw + gx, h: 62, act: () => 'close' }];
        },
        move() {},
        press() { return 'close'; },
        back() { return 'close'; },
        top() { return true; },
        view: () => view(st, now()),
    };
}

module.exports = { healthSheet, view, ago, SAMPLE_MS, LOG_MS };
