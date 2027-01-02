'use strict';
/**
 * mc_settings.js - 230i's own Settings page (1.1.14), in the Pit Wall look, on the whole iDrive 8 screen with the side
 * menu (main.js draws it where the kit runs the screen full; elsewhere the kit's own Settings stay).
 *
 *   Settings   the app's settings (app.json), a page of rows at a time: a switch is turned by a tap, any other opens
 *              its values on the right to pick from. With none open, the right side has the pages: Health, Trip
 *              summary, QR log: short (drawn by 230i, full screen, mc_health.js / mc_trips.js / the kit's
 *              qrlog.js), then the kit's own: QR log and Settings history (the kit's screens) and Stop all.
 *
 *   settingsPage(ctx, o)  o: { rows: () => the app's rows [{ label, value, open }], kit: () => the kit's rows
 *                         [{ label, value, open, color, kit }], page: (what) => show 'settings' or a sheet, redraw }
 *     .draw(cv, t, G)     the Settings page (in the page's 1600 x 520 coordinates)
 *     .drawSheet(cv, t, G, sheet)  one of the pages a row opened, over a panel: its taps through the sheet's own targets
 * Nothing is sent to the car here: a setting is the kit's settings.set, as its own Settings do.
 */
const isNum = (x) => typeof x === 'number' && isFinite(x);

/** The values a setting offers: [[value, text]] (sheet.js values), null for a switch. */
function values(s, settings) {
    if (s.type === 'choice') return (s.options || []).map((o) => [o[0], o[1]]);
    if (s.type === 'number') {
        const text = (v) => (settings && settings.numberText ? settings.numberText(s, v)
            : s.labels && s.labels[String(v)] !== undefined ? s.labels[String(v)] : String(v) + (s.unit ? ' ' + s.unit : ''));
        return (s.steps || []).map((v) => [v, text(v) + (s.markDefault && v === s.default ? ' (default)' : '')]);
    }
    return null;
}
/** A setting's value in words (the kit's Settings.display; elsewhere worked out the same way). */
function shown(s, settings) {
    if (settings.display) return settings.display(s.key);
    const v = settings.get(s.key);
    if (s.type === 'bool') return v ? 'On' : 'Off';
    const vs = values(s, settings) || [], o = vs.find((x) => x[0] === v);
    return o ? o[1] : String(v);
}

const ROWS = 6, ROW_H = 54, ROW_GAP = 6, ROW_Y = 96, OPT_H = 50, OPT_GAP = 7;

function settingsPage(ctx, o) {
    const settings = ctx.settings;
    const schema = () => settings.schema || (ctx.spec && ctx.spec.settings) || [];
    const offered = () => schema().filter((s) => (settings.shown ? settings.shown(s) : !s.hidden));
    const st = { top: 0, open: null, optTop: 0 };

    function rowBox(cv, t, x, y, w, h, on, color) {
        cv.roundRect(x, y, w, h, 3, on ? '#2f9bff2e' : '#ffffff0a');
        if (on) cv.fillRect(x, y + 8, 3, h - 16, '#2f9bff');
        if (color) cv.fillRect(x, y + 8, 3, h - 16, color);
    }
    function chevron(cv, x, cy, c) { cv.polyline([[x - 5, cy - 8], [x + 2, cy], [x - 5, cy + 8]], 2, c); }
    function fitText(cv, s, size, w, opt) {
        let out = String(s);
        if (cv.textWidth(out, size, opt) <= w) return out;
        while (out.length > 3 && cv.textWidth(out + '…', size, opt) > w) out = out.slice(0, -1);
        return out + '…';
    }

    function draw(cv, t, G) {
        const list = offered(), n = list.length;
        st.top = Math.max(0, Math.min(st.top, Math.max(0, n - ROWS)));
        // ---- the settings ----
        G.panel(cv, t, 24, 44, 900, 468, 'Settings');
        const ver = ctx.spec && ctx.spec.version ? '230i ' + ctx.spec.version : '';
        if (ver) cv.text(ver, 900, 80, 18, t.dim, { align: 'right' });
        const x = 48, w = 852;
        list.slice(st.top, st.top + ROWS).forEach((s, i) => {
            const y = ROW_Y + i * (ROW_H + ROW_GAP), cy = y + ROW_H / 2, on = st.open && st.open.key === s.key, bool = s.type === 'bool';
            rowBox(cv, t, x, y, w, ROW_H, on);
            const val = shown(s, settings);
            let right = x + w - 20;
            if (bool) {
                const v = !!settings.get(s.key), tw = 58, th = 30;
                cv.roundRect(right - tw, cy - th / 2, tw, th, th / 2, v ? '#2f9bff' : '#ffffff29');
                cv.circle(v ? right - th / 2 : right - tw + th / 2, cy, th / 2 - 4, '#ffffff');
                right -= tw + 18;
            } else { chevron(cv, right - 2, cy, t.dim); right -= 24; }
            const vw = bool ? 0 : Math.min(330, cv.textWidth(val, 20));
            if (!bool) cv.text(fitText(cv, val, 20, 330), right, cy + 7, 20, on ? t.text : t.dim, { align: 'right' });
            cv.text(fitText(cv, s.label, 21, right - vw - 24 - (x + 20)), x + 20, cy + 7, 21, t.text);
            if (cv.own && cv.target) cv.target(x, y, w, ROW_H, () => {
                if (bool) { settings.set(s.key, !settings.get(s.key), 'user'); return o.redraw(); }
                st.open = on ? null : s; st.optTop = 0;
                return o.redraw();
            }, 'set-' + s.key, 3);
            if (cv.noteWidget) cv.noteWidget('button', { x, y, w, h: ROW_H, label: s.label, key: 'set-' + s.key, value: val, on });
        });
        // paging: a page of rows at a time
        const by = ROW_Y + ROWS * (ROW_H + ROW_GAP) + 2, last = Math.min(n, st.top + ROWS);
        cv.text(n ? (st.top + 1) + ' to ' + last + ' of ' + n : 'No settings', x, by + 28, 18, t.dim);
        G.button(cv, t, x + w - 360, by, 170, 40, 'Previous', () => { st.top = Math.max(0, st.top - ROWS); return o.redraw(); },
            { key: 'set-prev', busy: st.top === 0 });
        G.button(cv, t, x + w - 180, by, 180, 40, 'Next', () => { st.top = Math.min(Math.max(0, n - ROWS), st.top + ROWS); return o.redraw(); },
            { key: 'set-next', busy: last >= n });
        // ---- the right side: the open setting's values, or the pages ----
        const rx = 940, rw = 636, ix = rx + 24, iw = rw - 48;
        if (st.open) {
            const s = st.open, vs = values(s, settings) || [], cur = settings.get(s.key);
            G.panel(cv, t, rx, 44, rw, 468, null);
            const words = String(s.label).split(' '), lines = [];
            words.forEach((wd) => { const l = lines.length - 1; if (l >= 0 && cv.textWidth(lines[l] + ' ' + wd, 24, { font: 'bold' }) <= iw) lines[l] += ' ' + wd; else lines.push(wd); });
            lines.slice(0, 2).forEach((l, i) => cv.text(l, ix, 80 + i * 30, 24, t.text, { font: 'bold' }));
            const y0 = 80 + Math.min(2, lines.length) * 30 + 6, room = 452 - y0, fit = Math.max(1, Math.floor((room + OPT_GAP) / (OPT_H + OPT_GAP)));
            const cols = vs.length > fit ? 2 : 1, per = fit * cols, cw = cols === 2 ? (iw - 10) / 2 : iw;
            st.optTop = Math.max(0, Math.min(st.optTop, Math.max(0, vs.length - per)));
            vs.slice(st.optTop, st.optTop + per).forEach((v, k) => {
                const ox = ix + (cols === 2 ? Math.floor(k / fit) * (cw + 10) : 0), oy = y0 + (k % fit) * (OPT_H + OPT_GAP), on = v[0] === cur;
                rowBox(cv, t, ox, oy, cw, OPT_H, on);
                cv.circle(ox + cw - 24, oy + OPT_H / 2, 11, on ? '#2f9bff' : '#ffffff40');
                cv.circle(ox + cw - 24, oy + OPT_H / 2, on ? 4 : 9, on ? '#ffffff' : t.bg);
                cv.text(fitText(cv, v[1], 20, cw - 64), ox + 18, oy + OPT_H / 2 + 7, 20, on ? t.text : t.dim);
                if (cv.own && cv.target) cv.target(ox, oy, cw, OPT_H, () => {
                    if (v[0] !== settings.get(s.key)) settings.set(s.key, v[0], 'user');
                    st.open = null;
                    return o.redraw();
                }, 'opt-' + s.key + '-' + v[0], 3);
                if (cv.noteWidget) cv.noteWidget('button', { x: ox, y: oy, w: cw, h: OPT_H, label: v[1], key: 'opt-' + s.key + '-' + v[0], on });
            });
            const more = vs.length > per;
            if (more) G.button(cv, t, ix, 460, 150, 40, 'More', () => { st.optTop = st.optTop + per >= vs.length ? 0 : st.optTop + per; return o.redraw(); }, { key: 'opt-more' });
            G.button(cv, t, ix + iw - 150, 460, 150, 40, 'Back', () => { st.open = null; return o.redraw(); }, { key: 'opt-back' });
            return;
        }
        G.panel(cv, t, rx, 44, rw, 468, 'Pages');
        const rows = o.rows().concat(o.kit());
        // as many rows as there are pages, down to 46 high (up to 8 fit above the note)
        const n2 = Math.min(rows.length, 8), PH = Math.max(46, Math.min(ROW_H, Math.floor((462 - ROW_Y + ROW_GAP) / Math.max(1, n2)) - ROW_GAP));
        rows.slice(0, n2).forEach((r, i) => {
            const y = ROW_Y + i * (PH + ROW_GAP), cy = y + PH / 2, val = typeof r.value === 'function' ? r.value() : r.value;
            rowBox(cv, t, ix, y, iw, PH, false, r.color);
            chevron(cv, ix + iw - 22, cy, t.dim);
            cv.text(fitText(cv, r.label, 21, iw - 60), ix + 20, cy - (PH < 54 ? 2 : 3), PH < 54 ? 20 : 21, r.color || t.text, r.color ? { font: 'bold' } : undefined);
            if (val) cv.text(fitText(cv, val, 16, iw - 60), ix + 20, cy + (PH < 54 ? 17 : 19), PH < 54 ? 15 : 16, t.dim);
            const key = 'page-' + String(r.label).toLowerCase().replace(/[^a-z]+/g, '-');
            if (cv.own && cv.target) cv.target(ix, y, iw, PH, () => o.open(r), key, 3);
            if (cv.noteWidget) cv.noteWidget('button', { x: ix, y, w: iw, h: PH, label: r.label, key });
        });
        if (ctx.spec && ctx.spec.title) cv.text('Only changes what it says. Everything else here only reads the car.', ix, 482, 16, t.dim);
    }

    /** A page a row opened (a sheet: draw(r, t) -> [{ x, y, w, h, act }]), on its panel; 'close' goes back to Settings. */
    // the pages' own rounded pills and cards drawn square, as the rest of the Pit Wall look (the same shapes, corners 4)
    const SQ = 4, sq = new WeakMap();
    function square(cv) {
        if (sq.has(cv)) return sq.get(cv);
        const p = new Proxy(cv, { get(tg, k) {
            if (k === 'roundRect') return (x, y, w, h, r, c) => tg.roundRect(x, y, w, h, Math.min(r, SQ), c);
            if (k === 'strokeRoundRect') return (x, y, w, h, r, lw, c) => tg.strokeRoundRect(x, y, w, h, Math.min(r, SQ), lw, c);
            if (k === 'card') return (x, y, w, h, r, st) => tg.card(x, y, w, h, Math.min(r, SQ), st);
            const v = tg[k];
            return typeof v === 'function' ? v.bind(tg) : v;
        }, set(tg, k, v) { tg[k] = v; return true; } });
        sq.set(cv, p);
        return p;
    }
    function drawSheet(cv, t, G, sheet) {
        G.panel(cv, t, 24, 44, 1552, 468, null);
        let targets = [];
        try { targets = sheet.draw(square(cv), t) || []; } catch (e) { if (ctx.log) ctx.log.warn('settings page: ' + ((e && e.message) || e)); }
        targets.forEach((q, i) => {
            if (cv.own && cv.target) cv.target(q.x, q.y, q.w, q.h, () => Promise.resolve(q.act && q.act()).then((v) => (v === 'close' ? o.page('settings') : o.redraw())), 'sheet-' + i, 4);
        });
        return targets;
    }

    return { draw, drawSheet, state: st, values, shown, isNum };
}

module.exports = { settingsPage, values, shown };
