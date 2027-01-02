'use strict';
/**
 * mc_pitwall.js - the Pit Wall look of 230i's inside pages (every page but Home): a motorsport style of its own, so
 * the pages no longer look like the other apps built on the same kit (its tab row, striped panels, Ubuntu lettering).
 *
 *   - Barlow Semi Condensed (pitwall/*.json, the kit's atlas format: tools/make-pitwall-fonts.py), given to the
 *     kit's fonts with fonts.provide (a marked kit change) and read from the build's pitwall.pack (kit/runtime/pack.js)
 *   - on iDrive 8 the whole screen: a side menu of the pages down the left (no kit header at all: the page is bare,
 *     as Home is) and the page itself scaled up into the rest of the screen, edge to edge
 *   - calm, square panels with a small cut corner and a thin blue-to-red line down their left side; plain square
 *     buttons and choices; a fine-ticked rev dial; thin bars; small capitals for labels
 *
 *   fonts(log)                          hand the atlases to the kit (once); true when it took them
 *   layout(R)                           where the page goes: { s, ox, oy, rail } for shownRect R (iDrive 8), else null
 *   mapped(cv, m, fontMap)              cv, drawing in page coordinates scaled by m (and the fonts swapped)
 *   rail(cv, R, page, o)                the side menu over the whole screen's back (o: { items, sel, open, badge, KG })
 *   widgets(KG)                         the pages' G: panel, button, segment, readout, bar, pill, gear, radial in this
 *                                       look, the rest the kit's (isNum, smooth, onColour, ...)
 *   THEME                               the colours (the kit's theme keys)
 *
 * The widgets keep the kit's behaviour: a button only where the kit runs the screen (cv.own), a confirm button's first
 * press arms it (Confirm for 5 s), the second runs it; a pressed one lights for a moment. cv.noteWidget(kind, info),
 * where the canvas has it (the tests), is told what was drawn.
 * Nothing here is animated: each widget is a few fills, drawn when the page draws.
 */
const path = require('path');

const BLUE = '#2f9bff', PURP = '#7a2bd6', RED = '#eb1e3c', GRAD = [BLUE, PURP, RED];
const THEME = {
    name: 'Pit Wall',
    bg: '#06070a', panelTop: '#0f121a', panelBottom: '#0b0d13', panelEdge: '#1d2230',
    tab: '#f3f5f8', track: '#151922', tick: '#3a4255', text: '#f3f5f8', dim: '#8891a3',
    accent: BLUE, accent2: '#7fd1ff', ok: BLUE, warn: '#ffb020', crit: RED, cold: '#7fd1ff',
    glow: '#2f9bff55', stripes: GRAD, oil: RED,
    bar: BLUE, hang: '#7fd1ff', sel: BLUE, selText: '#ffffff', marker: '#7fd1ff',
    ramp: ['#103a6e', BLUE, '#8fe0ff'], hotRamp: [BLUE, PURP, RED],
};
const FONTS = { label: 'pw_label', bold: 'pw_bold', num: 'pw_num', light: 'pw_label', gear: 'pw_gear' };
const RAIL = 250;                   // the side menu's width, in page px
const SRC = { x0: 24, y0: 44, x1: 1576, y1: 512 };   // what the pages draw in (their panels), page px

const isNum = (x) => typeof x === 'number' && isFinite(x);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
function rgba(c) {
    const s = String(c).replace('#', '');
    return [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16), s.length >= 8 ? parseInt(s.slice(6, 8), 16) : 255];
}
const alpha = (c, a) => { const v = rgba(c); return '#' + v.slice(0, 3).map((n) => ('0' + n.toString(16)).slice(-2)).join('') + ('0' + Math.round(clamp(a, 0, 1) * 255).toString(16)).slice(-2); };
function mix(a, b, f) {
    const x = rgba(a), y = rgba(b);
    return '#' + [0, 1, 2].map((i) => ('0' + Math.round(x[i] + (y[i] - x[i]) * clamp(f, 0, 1)).toString(16)).slice(-2)).join('');
}
const along = (f) => (f < 0.5 ? mix(BLUE, PURP, f * 2) : mix(PURP, RED, (f - 0.5) * 2));

// the kit's words in the HMI's language (its canvas translates a string; an upper-cased one is drawn as it is)
let tr = (s) => String(s);
try { tr = require('./kit/i18n').t; } catch (e) { /* the tests: as it is */ }
const upper = (s) => String(tr(String(s))).toUpperCase().replace(/230I/g, '230i');   // (the car's name keeps its small i)

/* ---------------- fonts ---------------- */
// the kit's fonts and data packs (read when this file loads, with the rest of the app)
let KF = null, KP = null;
try { KF = require('./kit/fonts'); KP = require('./kit/pack'); } catch (e) { KF = KP = null; }
let given = null;
function fonts(log) {
    if (given !== null) return given;
    given = false;
    try {
        const F = KF;
        if (!F || !KP || typeof F.provide !== 'function') return given;
        let src = null;
        const read = (name) => {
            if (!src) src = KP.open(path.join(__dirname, 'pitwall'));
            const j = src.json(name + '.json');
            if (!j || !j.sizes) throw new Error('no ' + name);
            return j;
        };
        Array.from(new Set(Object.keys(FONTS).map((k) => FONTS[k]))).forEach((name) => F.provide(name, () => read(name)));
        given = true;
    } catch (e) { if (log) log.warn('pit wall fonts: ' + ((e && e.message) || e)); }
    return given;
}

/* ---------------- where the page goes ---------------- */
/** On iDrive 8 (R.free: the page draws up through the header row): the side menu at the left, the page scaled up into the rest. */
function layout(R, place) {
    if (!R || !R.free) return null;
    const cx0 = R.x0 + RAIL + 14, cx1 = R.x1 - 14, cy0 = R.top + 10, cy1 = 516;
    const sw = SRC.x1 - SRC.x0, sh = SRC.y1 - SRC.y0, s = Math.min((cx1 - cx0) / sw, (cy1 - cy0) / sh);
    // (on whole screen pixels where the placement is known: a QR code's modules stay sharp)
    const k = place && place.scale > 0 ? place.scale : 0, snap = (v) => (k ? Math.round(v * k) / k : v);
    return { s, ox: snap(cx0 + ((cx1 - cx0) - sw * s) / 2 - SRC.x0 * s), oy: snap(cy0 - SRC.y0 * s), rail: RAIL };
}
/** A touch at page x, y back into the page's own coordinates (the inverse of m). */
const unmap = (m, x, y) => (m ? [(x - m.ox) / m.s, (y - m.oy) / m.s] : [x, y]);

/** cv, drawing in page coordinates scaled by m ({ s, ox, oy }, or none: as it is), with the fonts swapped by fontMap. */
function mapped(cv, m, fontMap) {
    const s = m ? m.s : 1, ox = m ? m.ox : 0, oy = m ? m.oy : 0;
    const X = (x) => ox + s * x, Y = (y) => oy + s * y, L = (v) => v * s;
    const P = (pts) => pts.map((p) => [X(p[0]), Y(p[1])]);
    const O = (o) => {
        if (!fontMap && s === 1) return o;
        const r = Object.assign({}, o);
        if (fontMap) r.font = fontMap[r.font || 'label'] || r.font;
        if (r.spacing) r.spacing *= s;
        return r;
    };
    const own = {
        fillRect: (x, y, w, h, c) => cv.fillRect(X(x), Y(y), L(w), L(h), c),
        gradientRect: (x, y, w, h, st) => cv.gradientRect(X(x), Y(y), L(w), L(h), st),
        roundRect: (x, y, w, h, r, c) => cv.roundRect(X(x), Y(y), L(w), L(h), L(r), c),
        strokeRoundRect: (x, y, w, h, r, lw, c) => cv.strokeRoundRect(X(x), Y(y), L(w), L(h), L(r), L(lw), c),
        card: (x, y, w, h, r, st) => cv.card(X(x), Y(y), L(w), L(h), L(r), st),
        rampRect: (x, y, w, h, r, st, sx, sw) => cv.rampRect(X(x), Y(y), L(w), L(h), L(r), st, sx == null ? sx : X(sx), sw == null ? sw : L(sw)),
        circle: (cx, cy, r, c) => cv.circle(X(cx), Y(cy), L(r), c),
        arc: (cx, cy, r0, r1, a0, a1, c, o) => cv.arc(X(cx), Y(cy), L(r0), L(r1), a0, a1, c, o),
        line: (xa, ya, xb, yb, lw, c) => cv.line(X(xa), Y(ya), X(xb), Y(yb), L(lw), c),
        polyline: (pts, lw, c) => cv.polyline(P(pts), L(lw), c),
        stroke: (pts, lw, c) => cv.stroke(P(pts), L(lw), c),
        quad: (pts, c) => cv.quad(P(pts), c),
        fill: (pts, c) => cv.fill(P(pts), c),
        fillUnder: (pts, by, c) => cv.fillUnder(P(pts), Y(by), c),
        picture: (p, x, y, w, h, r) => cv.picture(p, X(x), Y(y), L(w), L(h), r == null ? r : L(r)),
        text: (str, x, y, size, c, o) => cv.text(str, X(x), Y(y), size * s, c, O(o)) / s,
        textWidth: (str, size, o) => cv.textWidth(str, size * s, O(o)) / s,
        target: (x, y, w, h, run, key, r) => cv.target(X(x), Y(y), L(w), L(h), run, key, r == null ? r : L(r)),
        noteWidget: cv.noteWidget ? (kind, info) => cv.noteWidget(kind, info) : undefined,
        clear: () => undefined,              // (a sheet drawn on a page clears its background: the page has it already)
        __pw: { cv, m: m || null, fontMap: fontMap || null },     // (cached: a layer drawn at the screen's scale)
    };
    if (typeof Proxy !== 'function') return cv;
    return new Proxy(cv, {
        get(tg, p) {
            if (Object.prototype.hasOwnProperty.call(own, p)) return own[p];
            // screen pixels a page pixel (a QR code's modules on whole pixels: qrlog.js)
            if (p === 'textScale') return (tg.textScale || 1) * s;
            const v = tg[p];
            return typeof v === 'function' ? v.bind(tg) : v;
        },
        set(tg, p, v) { tg[p] = v; return true; },
    });
}

/* ---------------- the side menu ---------------- */
/** The whole screen's back and the side menu (a layer: drawn once a page and state, then blitted). */
function rail(cv, R, page, o) {
    const W = R.x1 - R.x0, H = 520 - R.top, key = ['pitwall-rail-2', W, H, page, o.sel, o.items.length, o.badge || ''].join('|');
    const n = o.items.length, y0 = 92, step = Math.min(54, (H - 16 - y0) / n), ih = step - 8;
    const draw = (c) => {
        c.gradientRect(0, 0, W, H, [[0, '#0b0d12'], [1, THEME.bg]]);
        c.fillRect(0, 0, RAIL, H, '#090b0f');
        c.fillRect(RAIL, 0, 1, H, '#ffffff1a');
        // the name, and the M colours as three short bars under it
        c.text('230i', 28, 52, 40, THEME.text, { font: FONTS.bold, literal: true });
        [BLUE, PURP, RED].forEach((k, i) => c.fillRect(30 + i * 22, 66, 18, 3, k));
        if (o.badge) { c.roundRect(150, 26, 76, 28, 4, alpha('#ffb020', 0.18)); c.text(String(o.badge), 188, 46, 18, '#ffb020', { font: FONTS.bold, align: 'center', literal: true }); }
        o.items.forEach((it, i) => {
            const y = y0 + i * step, on = i === o.sel;
            if (on) { c.roundRect(14, y, RAIL - 28, ih, 4, '#ffffff12'); c.gradientRect(14, y + 6, 3, ih - 12, [[0, BLUE], [1, RED]]); }
            c.text(String(tr(it.label)), 34, y + ih / 2 + 8, 23, on ? '#ffffff' : THEME.dim, { font: on ? FONTS.bold : FONTS.label, literal: true });
        });
    };
    const KG = o.KG;
    if (KG && typeof KG.layer === 'function' && typeof cv.blit === 'function') cv.blit(KG.layer(key, W, H, draw, cv.textScale), R.x0, R.top);
    else { const m = mapped(cv, { s: 1, ox: R.x0, oy: R.top }); draw(m); }
    // each row opens its page (the controller turns through them as through any page's buttons)
    o.items.forEach((it, i) => {
        if (cv.own && cv.target) cv.target(R.x0 + 14, R.top + y0 + i * step, RAIL - 28, ih, () => o.open(it, i), 'rail-' + it.key, 4);
    });
    if (cv.noteWidget) cv.noteWidget('rail', { items: o.items.map((x) => x.label), sel: o.sel });
}

/* ---------------- the widgets ---------------- */
/**
 * A widget's part that stays the same from frame to frame (a panel, a dial's unlit blocks and numbers): drawn once into
 * a layer at the screen's scale (the kit's G.layer: the renderer keeps it) and blitted, as the kit's own panels are.
 * draw(c) draws in page coordinates. Without a layer (the tests, a canvas that is not mapped): drawn as it is.
 */
function cached(KG, cv, key, x, y, w, h, draw) {
    const pw = cv.__pw;
    if (!pw || !KG || typeof KG.layer !== 'function' || typeof pw.cv.blit !== 'function') { draw(cv); return; }
    const m = pw.m || { s: 1, ox: 0, oy: 0 }, s = m.s, pad = 4;
    const lx = Math.floor(m.ox + s * (x - pad)), ly = Math.floor(m.oy + s * (y - pad));
    const fx = (m.ox + s * (x - pad)) - lx, fy = (m.oy + s * (y - pad)) - ly;        // the layer on whole pixels: the rest inside it
    const L = KG.layer(['pitwall', key, w, h, s.toFixed(4), fx.toFixed(2), fy.toFixed(2), pw.fontMap ? 1 : 0].join('|'), Math.ceil((w + 2 * pad) * s + 2), Math.ceil((h + 2 * pad) * s + 2),
        (c) => draw(mapped(c, { s, ox: fx - s * (x - pad), oy: fy - s * (y - pad) }, pw.fontMap)), pw.cv.textScale);
    pw.cv.blit(L, lx, ly);
}

function widgets(KG) {
    const armed = new Map(), pressed = new Map(), PRESS_MS = 180;
    const lit = (key) => pressed.has(key) && Date.now() - pressed.get(key) < PRESS_MS;
    const pressing = (key, run) => () => { pressed.set(key, Date.now()); return run(); };
    const col = (t, c, d) => (c ? t[c] || c : d);
    const note = (cv, kind, info) => { if (cv.noteWidget) cv.noteWidget(kind, info); };
    const fmt = (v, d) => (isNum(v) ? v.toFixed(d || 0) : '--');
    const CAPS = { font: 'bold', spacing: 1.6, literal: true };          // the small labels: capitals, a little apart
    function fit(cv, s, size, w, opt) {
        if (cv.textWidth(s, size, opt) <= w) return size;
        return Math.max(12, size * w / Math.max(1, cv.textWidth(s, size, opt)));
    }

    const G = Object.assign({}, KG, {
        THEME,
        /** A panel: a dark face with a fine edge, its top right corner cut, a thin blue-to-red line down its left side. */
        panel(cv, t, x, y, w, h, title) {
            cached(KG, cv, ['panel2', title || '', t.name].join('|'), x, y, w, h, (cv) => {
                const c = 14;
                cv.fill([[x, y], [x + w - c, y], [x + w, y + c], [x + w, y + h], [x, y + h]], THEME.panelEdge);
                cv.fill([[x + 1, y + 1], [x + w - c - 0.4, y + 1], [x + w - 1, y + c + 0.4], [x + w - 1, y + h - 1], [x + 1, y + h - 1]], THEME.panelTop);
                cv.gradientRect(x, y, 3, h, [[0, BLUE], [0.55, PURP], [1, RED]]);
                if (title) cv.text(String(title), x + 22, y + 36, 25, t.text, { font: 'bold' });
            });
            note(cv, 'panel', { x, y, w, h, title });
            return { x, y, w, h };
        },
        button(cv, t, x, y, w, h, label, run, opts) {
            let o = opts || {};
            if (!cv.own) return 0;
            const key = o.key || label;
            if (o.confirm && run) {
                const act = run, live = () => armed.has(key) && Date.now() - armed.get(key) < 5000;
                if (live()) { label = 'Confirm'; o = Object.assign({}, o, { color: t.crit, primary: true }); }
                run = () => {
                    if (live()) { armed.delete(key); return act(); }
                    armed.set(key, Date.now());
                    return null;
                };
            }
            const size0 = Math.min(26, h * 0.42), opt = { font: 'bold' };
            if (!w) w = Math.max(h * 2.4, cv.textWidth(label, size0, opt) + h * 0.9);
            const r = 4, c = o.color || BLUE;
            if (o.primary) cv.roundRect(x, y, w, h, r, alpha(c, o.busy ? 0.35 : 0.9));
            else {
                cv.roundRect(x, y, w, h, r, o.busy ? '#ffffff08' : '#ffffff10');
                cv.strokeRoundRect(x, y, w, h, r, 1, o.color ? alpha(o.color, o.busy ? 0.3 : 0.75) : o.busy ? '#ffffff14' : '#ffffff2e');
            }
            if (lit(key)) cv.roundRect(x, y, w, h, r, alpha('#ffffff', 0.2));
            const fg = o.primary ? '#ffffff' : o.busy ? alpha(t.dim, 0.7) : o.color || t.text;
            const size = fit(cv, label, size0, w - 24, opt);
            cv.text(label, x + w / 2, y + h / 2 + size * 0.36, size, fg, { font: 'bold', align: 'center' });
            note(cv, 'button', { x, y, w, h, label, key, confirm: !!(opts && opts.confirm), primary: !!o.primary, busy: !!o.busy });
            if (!o.busy && run) cv.target(x, y, w, h, pressing(key, run), key, r);
            return w;
        },
        /** A row of choices in one box: the chosen one filled blue. */
        segment(cv, t, x, y, w, h, items) {
            if (!cv.own) return 0;
            const p = 3, iw = (w - 2 * p) / Math.max(1, items.length);
            cv.roundRect(x, y, w, h, 5, '#00000066');
            cv.strokeRoundRect(x, y, w, h, 5, 1, '#ffffff26');
            items.forEach((it, i) => {
                const ix = x + p + i * iw, key = it.key || it.label;
                if (it.on) cv.roundRect(ix, y + p, iw, h - 2 * p, 3, alpha(BLUE, it.busy ? 0.4 : 0.88));
                else if (i && !items[i - 1].on) cv.fillRect(ix, y + 10, 1, h - 20, '#ffffff1f');
                if (lit(key)) cv.roundRect(ix, y + p, iw, h - 2 * p, 3, alpha('#ffffff', 0.18));
                const size = fit(cv, it.label, Math.min(22, Math.max(17, h * 0.44)), iw - 16, { font: 'bold' });
                cv.text(it.label, ix + iw / 2, y + h / 2 + size * 0.36, size, it.on ? (it.busy ? alpha('#ffffff', 0.6) : '#ffffff') : it.busy ? alpha(t.dim, 0.55) : t.dim,
                    { font: it.on ? 'bold' : 'label', align: 'center' });
                note(cv, 'segment', { x: ix, y, w: iw, h, label: it.label, key, on: !!it.on, busy: !!it.busy, seg: iw });
                if (!it.busy && it.run) cv.target(ix + 0.5, y + p, iw - 1, h - 2 * p, pressing(key, it.run), key, 3);
            });
            return w;
        },
        readout(cv, t, x, y, g) {
            const al = g.align || 'left', size = g.size || 64, ls = g.labelSize || 17;
            let yy = y;
            if (g.label) { cv.text(upper(g.label), x, y + ls, ls, t.dim, Object.assign({ align: al }, CAPS)); yy += ls + 10; }
            const v = g.value, s = g.text != null ? String(g.text) : fmt(v, g.decimals);
            const has = g.text != null || isNum(v), c = has ? col(t, g.color, t.text) : t.dim;
            const us = g.unit ? ' ' + g.unit : '', uz = Math.max(18, Math.round(size * 0.34));
            const vw = cv.textWidth(s, size, { font: g.font || 'num' }), uw = us ? cv.textWidth(us, uz) : 0;
            const base = yy + size * 0.78, left = al === 'right' ? x - vw - uw : al === 'center' ? x - (vw + uw) / 2 : x;
            cv.text(s, left, base, size, c, { font: g.font || 'num' });
            if (us) cv.text(us, left + vw, base, uz, t.dim);
            note(cv, 'readout', g);
            return base - y + 8;
        },
        /** A thin bar on a scale: the fill blue (or the bar's colour) up to the value, the value over its right end. */
        bar(cv, t, x, y, w, h, g) {
            const min = g.min || 0, max = g.max == null ? 100 : g.max, v = g.value;
            cv.text(upper(g.label || ''), x, y + 24, 17, t.dim, CAPS);
            const uw = g.unit ? cv.textWidth(' ' + g.unit, 24) : 0;
            cv.text(fmt(v, g.decimals), x + w - uw, y + 34, 48, isNum(v) ? t.text : t.dim, { align: 'right', font: 'num' });
            if (g.unit) cv.text(' ' + g.unit, x + w, y + 34, 24, t.dim, { align: 'right' });
            const by = y + 50, bh = 8, f = isNum(v) ? clamp((v - min) / (max - min), 0, 1) : 0, c = col(t, g.color, BLUE);
            cached(KG, cv, ['bar2', w, h, min, max, t.name].join('|'), x, by - 4, w, bh + 34, (cv) => {
                cv.roundRect(x, by, w, bh, bh / 2, '#ffffff14');
                if (h >= 80) {
                    const marks = 4;
                    for (let k = 0; k <= marks; k++) {
                        const mx = x + w * k / marks;
                        if (k > 0 && k < marks) cv.fillRect(mx - 0.5, by + bh + 3, 1, 6, '#ffffff40');
                        cv.text(fmt(min + (max - min) * k / marks, 0), mx, by + bh + 28, 17, alpha(t.text, 0.6), { align: k === 0 ? 'left' : k === marks ? 'right' : 'center' });
                    }
                }
            });
            if (f > 0) cv.roundRect(x, by, Math.max(bh, w * f), bh, bh / 2, c);
            note(cv, 'bar', g);
        },
        pill(cv, t, x, y, w, h, text, g) {
            g = g || {};
            const c = col(t, g.color, BLUE);
            cv.roundRect(x, y, w, h, 4, alpha(c, g.filled == null ? 0.16 : g.filled));
            cv.fillRect(x, y + 8, 3, h - 16, c);
            const size = fit(cv, text, g.size || 21, w - 30, { font: 'bold' });
            cv.text(text, x + w / 2, y + h / 2 + size * 0.36, size, g.textColor ? col(t, g.textColor, t.text) : c, { align: 'center', font: 'bold' });
            note(cv, 'pill', { x, y, w, h, text, g });
            return w;
        },
        gear(cv, t, cx, baseY, g) {
            const gr = g.gear, st = g.stage, size = g.size || 200;
            const s = st === 'P' || st === 'R' || st === 'N' ? st : gr === -1 ? 'R' : isNum(gr) && gr > 0 ? String(gr) : st === 'D' ? 'D' : gr === 0 ? 'N' : '-';
            const bw = size * 0.74, bh = size * 0.92, by = baseY - size * 0.82;
            cv.roundRect(cx - bw / 2, by, bw, bh, 8, '#ffffff0a');
            cv.strokeRoundRect(cx - bw / 2, by, bw, bh, 8, 1, '#ffffff24');
            cv.text(upper('Gear'), cx, by + 24, 15, t.dim, Object.assign({ align: 'center' }, CAPS));
            cv.text(s, cx, baseY, size * 0.78, col(t, g.color, t.text), { align: 'center', font: 'gear' });
            note(cv, 'gear', g);
            return s;
        },
        /** The rev dial: a 270 degree track with fine ticks and the numbers outside, the fill blue to purple up to the value, the red zone from the limit. */
        radial(cv, t, cx, cy, r, g) {
            const min = g.min || 0, max = g.max == null ? 100 : g.max, v = g.value;
            const sv = KG && KG.smooth ? KG.smooth('pw-radial|' + cx + '|' + cy, v) : v;
            const f = isNum(sv) ? clamp((sv - min) / (max - min), 0, 1) : 0, lim = g.limit == null ? max : g.limit;
            const thick = Math.max(14, r * 0.08), r0 = r - thick, A = (val) => -135 + clamp((val - min) / (max - min), 0, 1) * 270;
            const div = g.tickDiv || 1, every = g.majorEvery || 2, ticks = g.ticks || 10, R = r + 44;
            // the track, the ticks, the numbers and the red zone: the same each frame (a layer); the fill over them
            cached(KG, cv, ['radial2', r, min, max, lim, ticks, every, div, g.label || '', t.name].join('|'), cx - R, cy - R, 2 * R, 2 * R, (cv) => {
                cv.arc(cx, cy, r0, r, -135, 135, '#ffffff12');
                cv.arc(cx, cy, r + 6, r + 10, A(lim), 135, alpha(RED, 0.9));
                for (let i = 0; i <= ticks; i++) {
                    const val = min + (i / ticks) * (max - min), a = A(val) * Math.PI / 180, major = i % every === 0;
                    const ri = r0 - (major ? 14 : 8), ro = r0 - 4;
                    cv.line(cx + Math.sin(a) * ri, cy - Math.cos(a) * ri, cx + Math.sin(a) * ro, cy - Math.cos(a) * ro, major ? 2.5 : 1.5, val >= lim ? alpha(RED, 0.9) : major ? '#ffffff80' : '#ffffff40');
                    if (major) {
                        const lr = r0 - 38;
                        cv.text(String(Math.round(val / div)), cx + Math.sin(a) * lr, cy - Math.cos(a) * lr + 8, 22, val >= lim ? RED : t.dim, { align: 'center', font: 'label' });
                    }
                }
                if (g.label) cv.text(upper(g.label), cx, cy + r * 0.56, 17, t.dim, Object.assign({ align: 'center' }, CAPS));
            });
            if (f > 0.002) {
                const ae = -135 + f * 270;
                cv.arc(cx, cy, r0, r, -135, ae, BLUE, { ramp: [BLUE, PURP, RED], rampFrom: -135, rampTo: A(lim) });
                const a = ae * Math.PI / 180;
                cv.line(cx + Math.sin(a) * (r0 - 2), cy - Math.cos(a) * (r0 - 2), cx + Math.sin(a) * (r + 2), cy - Math.cos(a) * (r + 2), 3, '#ffffff');
            }
            const big = Math.round(r * 0.5);
            cv.text(isNum(v) ? String(Math.round(v)) : '--', cx, cy + big * 0.34, big, isNum(v) ? t.text : t.dim, { align: 'center', font: 'num' });
            note(cv, 'radial', g);
        },
    });
    return G;
}

module.exports = { THEME, FONTS, RAIL, SRC, GRAD, fonts, layout, unmap, mapped, rail, widgets };
