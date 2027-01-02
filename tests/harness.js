'use strict';
/**
 * harness.js - runs 230i's own code (main.js, mc_bg.js, mc_model.js, mc_units.js) against stand-ins for everything
 * else: the kit, the reused light engine and the car. None of the kit's or Ambient config's code runs here; the
 * stand-ins only record what 230i asks of them. Text widths come from the kit's font atlases, read as data.
 *
 *   const h = require('./harness').load({ settings: {...} });
 *   await h.started;   h.tab(i); await h.frame();   h.tap(x, y); h.touch(phase, x, y)
 *   h.calls (what the stand-ins were asked), h.last (the last frame's texts, targets, buttons)
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const Module = require('module');
const EventEmitter = require('events');

const APP = path.join(__dirname, '..', 'apps', 'm230i_cabin');
const FONTS = path.join(__dirname, '..', 'kit', 'runtime', 'fonts');
const MINE = ['main.js', 'mc_bg.js', 'mc_model.js', 'mc_units.js', 'mc_exterior.js', 'mc_extview.js', 'mc_health.js', 'mc_shortlog.js', 'mc_trips.js', 'mc_pitwall.js', 'mc_settings.js', 'cluster_performance_data.js', 'cluster_performance.js', 'cluster_performance_view.js'];
// the Pit Wall look's own atlases (mc_pitwall.js), beside the kit's
const PITWALL = path.join(APP, 'pitwall');
// Ambient config's sequence helpers: pure (no car), run for real so the Exterior page's grid is checked
const REAL = ['presets.js', 'lever.js'];

// ---- fonts, as data: which characters each size has, and their advances ----
const fontCache = {};
function family(name) {
    if (!fontCache[name]) {
        const own = path.join(PITWALL, name + '.json');
        fontCache[name] = JSON.parse(fs.readFileSync(fs.existsSync(own) ? own : path.join(FONTS, name + '.json'), 'utf8')).sizes;
    }
    return fontCache[name];
}
function pick(name, size) {
    const fam = family(name || 'label');
    let best = null;
    fam.forEach((f) => { if (f.size >= size && (!best || f.size < best.size)) best = f; });
    return best || fam[fam.length - 1];
}
function measure(s, size, font) {
    const f = pick(font, size);
    let w = 0;
    for (const ch of String(s)) { const g = f.glyphs[String(ch.codePointAt(0))]; w += g ? g[6] : 0; }
    return w * size / f.size;
}
function missing(s, size, font) {
    const f = pick(font, size), out = [];
    for (const ch of String(s)) if (ch !== ' ' && !f.glyphs[String(ch.codePointAt(0))]) out.push(ch);
    return out;
}

// ---- the recording canvas ----
class Rec {
    constructor(w, h) { this.w = w; this.h = h; this.own = true; this.reset(); }
    reset() { this.ops = 0; this.texts = []; this.targets = []; this.buttons = []; this.panels = []; this.tabs = null; this.rail = null; return this; }
    clear() { this.reset(); this.ops++; return this; }
    text(s, x, y, size, c, o) {
        this.ops++;
        const font = (o && o.font) || 'label', w = measure(s, size, font), al = (o && o.align) || 'left';
        const x0 = al === 'center' ? x - w / 2 : al === 'right' ? x - w : x;
        this.texts.push({ s: String(s), x: x0, y, w, size, font, color: c });
        return w;
    }
    textWidth(s, size, o) { return measure(s, size, (o && o.font) || 'label'); }
    target(x, y, w, h, run, key) { this.targets.push({ x, y, w, h, run, key: String(key) }); return this; }
    /** What a widget of the app's own (mc_pitwall.js) drew: kept as the kit stand-ins keep theirs. */
    noteWidget(kind, info) {
        const c = this.calls || {};
        if (kind === 'panel') this.panels.push({ x: info.x, y: info.y, w: info.w, h: info.h, title: info.title });
        else if (kind === 'button' || kind === 'segment') this.buttons.push(info);
        else if (kind === 'radial') c.radial = info;
        else if (kind === 'gear') c.gear = info;
        else if (kind === 'bar') (c.bars = c.bars || []).push(info);
        else if (kind === 'rail') this.rail = info;
        if (this.draw) this.draw.push(['widget', kind, info]);
    }
}
['fillRect', 'gradientRect', 'roundRect', 'strokeRoundRect', 'card', 'rampRect', 'circle', 'arc', 'line', 'polyline', 'quad', 'fillUnder', 'blit', 'picture', 'image', 'fill']
    .forEach((m) => { Rec.prototype[m] = function () { this.ops++; if (this.draw) this.draw.push([m].concat(Array.prototype.slice.call(arguments))); return this; }; });
// the pictures a frame draws (the Home emblem, the tiles), with where and how large
const recPicture = Rec.prototype.picture;
Rec.prototype.picture = function (p, x, y, w, h, r) { if (this.calls) (this.calls.pictures = this.calls.pictures || []).push({ p, x, y, w, h }); return recPicture.apply(this, arguments); };
// (the sketch: every draw kept in order, for tests/sketch.js)
const recText = Rec.prototype.text;
Rec.prototype.text = function (s, x, y, size, c, o) { const w = recText.call(this, s, x, y, size, c, o); if (this.draw) this.draw.push(['text', String(s), x, y, size, c, o || {}]); return w; };
const recClear = Rec.prototype.clear;
Rec.prototype.clear = function (c) { recClear.call(this, c); if (this.sketch) this.draw = [['bg', c]]; return this; };

// ---- the kit's gauges, as stand-ins that record (buttons keep the kit's confirm: first press arms, the second runs) ----
function makeG(calls) {
    const armed = new Map();
    const isNum = (x) => typeof x === 'number' && isFinite(x);
    const smooth = (k, v) => v;
    const G = {
        isNum, smooth, TOP: 44, BOTTOM: 512,
        clamp: (x, a, b) => Math.max(a, Math.min(b, x)),
        onColour: () => '#ffffff',
        panel(cv, t, x, y, w, h, title) { if (cv.draw) cv.draw.push(['panel', x, y, w, h]); cv.ops += 4; cv.panels.push({ x, y, w, h, title }); if (title) cv.text(title, x + 18, y + 30, 22, t.dim); return { x, y, w, h }; },
        radial(cv, t, cx, cy, r, g) { cv.ops += 30; calls.radial = g; if (cv.draw) cv.draw.push(['radial', cx, cy, r, g.value, g.min || 0, g.max, g.limit]); cv.text(isNum(g.value) ? String(Math.round(g.value)) : '--', cx, cy + r * 0.2, Math.round(r * 0.62), t.text, { align: 'center', font: 'num' }); cv.text(g.label, cx, cy + r * 0.82, 26, t.text, { align: 'center' }); },
        readout(cv, t, x, y, g) {
            cv.ops += 3;
            // as the kit's readout: the label, then the value's baseline 0.78 of its size under it
            const s = g.text != null ? String(g.text) : isNum(g.value) ? g.value.toFixed(g.decimals || 0) : '--', size = g.size || 64, ls = g.labelSize || 18;
            const yy = g.label ? y + ls + 10 : y, base = yy + size * 0.78, al = g.align || 'left';
            if (g.label) cv.text(g.label, x, y + ls, ls, t.dim, { align: al });
            const vw = measure(s, size, 'num'), us = g.unit ? ' ' + g.unit : '', uz = Math.max(18, Math.round(size * 0.36)), uw = us ? measure(us, uz, 'label') : 0;
            const left = al === 'right' ? x - vw - uw : al === 'center' ? x - (vw + uw) / 2 : x;
            cv.text(s, left, base, size, t.text, { font: g.font || 'num' });
            if (us) cv.text(us, left + vw, base, uz, t.dim);
            return base - y + 8;
        },
        gear(cv, t, cx, y, g) { cv.ops += 1; calls.gear = g; const st = g.stage === 'P' || g.stage === 'R' || g.stage === 'N' ? g.stage : isNum(g.gear) && g.gear > 0 ? String(g.gear) : '-'; cv.text(st, cx, y, g.size || 200, t.text, { align: 'center', font: 'gear' }); },
        bar(cv, t, x, y, w, h, g) { if (cv.draw) cv.draw.push(['bar', x, y + 44, w, 22, g.value, g.min, g.max, t[g.color] || g.color]); cv.ops += 12; cv.text(g.label, x, y + 26, 22, t.dim); cv.text(isNum(g.value) ? String(g.value) : '--', x + w - 40, y + 30, 44, t.text, { font: 'num', align: 'right' }); (calls.bars = calls.bars || []).push(g); },
        pill(cv, t, x, y, w, h, s, g) { if (cv.draw) cv.draw.push(['pill', x, y, w, h, t[(g && g.color)] || (g && g.color) || t.accent]); cv.ops += 2; cv.text(s, x + w / 2, y + h / 2 + 7, (g && g.size) || 20, t.text, { align: 'center', font: 'bold' }); return w; },
        frame(cv, t, tabs, sel, badges) { cv.ops += 10; cv.tabs = { tabs, sel, badges }; if (cv.chrome) cv.chrome.tabs = cv.tabs; if (cv.draw) cv.draw.push(['tabs', tabs, sel, t.sel]); },
        button(cv, t, x, y, w, h, label, run, o) {
            o = o || {};
            if (!cv.own) return 0;
            const key = o.key || label;
            let shown = label;
            const live = () => armed.has(key) && Date.now() - armed.get(key) < 5000;
            if (o.confirm && live()) shown = 'Confirm';
            cv.ops += 4;
            if (cv.draw) cv.draw.push(['button', x, y, w, h, !!o.primary, o.color || (shown === 'Confirm' ? t.crit : null), !!o.busy, shown === 'Confirm']);
            cv.text(shown, x + w / 2, y + h / 2 + 8, h * 0.42, t.text, { align: 'center' });
            cv.buttons.push({ x, y, w, h, label: shown, key, confirm: !!o.confirm, primary: !!o.primary, busy: !!o.busy });
            if (run && !o.busy) {
                const go = o.confirm ? () => { if (live()) { armed.delete(key); return run(); } armed.set(key, Date.now()); return null; } : run;
                cv.target(x, y, w, h, go, key);
            }
            return w;
        },
        segment(cv, t, x, y, w, h, items) {
            if (!cv.own) return 0;
            const iw = (w - 8) / Math.max(1, items.length), size = Math.min(20, Math.max(17, h * 0.46));
            if (cv.draw) cv.draw.push(['segbox', x, y, w, h]);
            items.forEach((it, i) => {
                const ix = x + 4 + i * iw;
                cv.ops += 3;
                if (cv.draw && it.on) cv.draw.push(['segon', ix, y + 4, iw, h - 8, t.sel]);
                cv.text(it.label, ix + iw / 2, y + h / 2 + 7, size, t.text, { align: 'center' });
                cv.buttons.push({ x: ix, y, w: iw, h, label: it.label, key: it.key || it.label, on: !!it.on, busy: !!it.busy, seg: iw });
                if (!it.busy && it.run) cv.target(ix, y + 4, iw, h - 8, it.run, it.key || it.label);
            });
            return w;
        },
    };
    return G;
}

const THEME = { name: 'M Tricolour', bg: '#04060a', text: '#f4f7fb', dim: '#8a95a6', accent: '#f4f7fb', accent2: '#81c4ff', ok: '#f4f7fb',
    warn: '#ffb020', crit: '#ef2b2d', cold: '#7fd1ff', oil: '#ef2b2d', sel: '#ef2b2d' };

function load(opts) {
    opts = opts || {};
    const calls = { diag: 0, lightsNew: 0, block: [], setLook: [], carColour: 0, setModeLook: [], find: 0, watches: [], images: 0, shutdowns: 0,
        holds: [], ambientWrites: 0, logs: [] };
    const spec = JSON.parse(fs.readFileSync(path.join(APP, 'app.json'), 'utf8'));
    // ---- settings as the kit keeps them: app.json defaults, then saved values ----
    const values = {}; spec.settings.forEach((s) => { values[s.key] = s.default; });
    Object.assign(values, opts.settings || {});
    const listeners = [];
    const settings = {
        get: (k) => values[k],
        set: (k, v) => { values[k] = v; listeners.slice().forEach((fn) => fn(k, v)); },
        onChange: (fn) => listeners.push(fn),
        values,
    };
    const log = { info: (m) => calls.logs.push(['info', m]), warn: (m) => calls.logs.push(['warn', m]), error: (m) => calls.logs.push(['error', String(m)]) };

    // ---- stand-ins for the reused light engine ----
    class Ambient extends EventEmitter {
        constructor() { super(); this.allowed = () => true; this.lightBlocked = false; this._mode = opts.mode === undefined ? 'sport' : opts.mode; }
        start() { return Promise.resolve(); }
        inventory() {}
        mode() { return this._mode; }
        variant() { return null; }
        mActive() { return null; }
        modes() { return this._mode ? ['sport', 'comfort', 'eco', 'adaptive'] : []; }
        setSlot() { if (this.allowed()) calls.ambientWrites++; }
    }
    class Lights extends EventEmitter {
        constructor(o) { super(); calls.lightsNew++; calls.lightsOpts = o; this.lights = []; this.state = opts.lightState || 'finding'; this.blind = false; this.error = null; this.held = false; this.scene = null; }
        find() { calls.find++; return Promise.resolve(this.lights); }
        block(on) { calls.block.push(on); }
        hold(k, on) { calls.holds.push([k, on]); return Promise.resolve(); }
        redraw() {}
    }
    const DEFAULT_LOOK = { kind: 'solid', upper: { rgb: [120, 60, 255], bright: 80 }, lower: { rgb: [120, 60, 255], bright: 80 }, speed: 2 };
    const copy = (x) => JSON.parse(JSON.stringify(x));
    class Control {
        constructor(o) { this.settings = o.settings; this._away = false; }
        look() { return copy(this.settings.get('look') || DEFAULT_LOOK); }
        on() { return !!this.settings.get('on'); }
        setLook(p) { calls.setLook.push(copy(p)); this.settings.set('look', Object.assign(this.look(), copy(p))); this.settings.set('on', true); }
        carColour() { calls.carColour++; this.settings.set('on', false); }
        setModeLook(m, l) { calls.setModeLook.push([m, l]); this.settings.set('mode_' + m, l); }
        modeLook(m) { const l = this.settings.get('mode_' + m); return l && typeof l === 'object' ? copy(l) : null; }
        modeOriginal(m) { return this.settings.get('mode_' + m) === 'original'; }
        start() {} away(on) { this._away = !!on; calls.away = this._away; } night() {} turn() {} doors() {} signals() {} apply() {} carDoorSetting() {}
    }
    class Others extends EventEmitter { constructor() { super(); this.comfort = !!opts.comfort; } start() { return this; } }
    class Diag { constructor() { calls.diag++; this.available = opts.diagAvailable !== false; } init() { return Promise.resolve(this); } }
    let power = null;
    const album = opts.albumTest ? {speed:0,stage:'P',demo:false,visible:true,focus:true,starts:0,stops:0,cars:0} : null;
    const SPEED='de.bmw.infotainment.vehicle.Vehicle2', GEAR='de.bmw.infrastructure.VehicleInformation';
    const gauge = opts.performanceTest ? {starts:0,stops:0,worker:null} : null;
    const realPerformance = gauge ? require(path.join(APP,'cluster_performance.js')).createPerformanceControl : null;
    const realAlbum = album ? require(path.join(APP, 'cluster_album_control.js')).createAlbumControl : null;
    const stubs = {
        './kit/mgu': { run: (impl) => { stubs._impl = impl; } },
        './kit/gauges': makeG(calls),
        // the Pit Wall look's atlases: handed to the kit's fonts (recorded), read from the pack (here the folder)
        './kit/fonts': { provide: (name) => { (calls.fontsGiven = calls.fontsGiven || []).push(name); } },
        './kit/pack': { open: (dir) => ({ json: (f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) }) },
        './kit/i18n': { t: (x) => String(x) },
        './kit/canvas': { withAlpha: (c, a) => String(c).slice(0, 7) + ('0' + Math.round(Math.max(0, Math.min(1, a)) * 255).toString(16)).slice(-2) },
        './kit/car': function Car() {
            if (!album) return { data: () => Object.assign({ rpm: null, speed: null, gLong: null, gLat: null, coolant: null, oil: null, gear: null, demo: false }, opts.car || {}) };
            album.cars++;
            const car={data:()=>({speed:album.speed,stage:album.stage,demo:album.demo}),
                onSample:(fn,reset)=>{album.sample=fn;album.reset=reset;}, subs:{}};
            car.subs[SPEED]={sub:{available:true,proxy:{getValue:async()=>({speedVehicleCentreOfGravity:album.speed})}}};
            car.subs[GEAR]={sub:{available:true,proxy:{getValue:async()=>({statusActualStageDrive:album.stage})}}};
            album.car=car;
            return car;
        },
        './kit/diag': { Diag },
        './kit/condition': { watchPower: (s, l, fn) => { power = fn; return Promise.resolve(null); }, conditionOf: (x) => (typeof x === 'number' ? x : undefined) },
        './kit/drivelog': { DriveLog: function DriveLog() { return { drives: () => opts.drives || [], rpm() {}, value() {}, sample() {}, reset() { calls.drivesReset = (calls.drivesReset || 0) + 1; } }; } },
        './kit/engine': function Engine() { return { redline: () => 7000, scaleMax: () => 8000, value: (k, p) => p.petrol, handlers: () => ({ statusVehiclePartType() {} }) }; },
        './ambient': { Ambient },
        './lights': { Lights },
        './control': { Control },
        './others': { Others },
        './scenes': {
            hsv(h, s, v) { const f = (n) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); }; return [Math.round(f(5) * 255), Math.round(f(3) * 255), Math.round(f(1) * 255)]; },
            hueOf: () => 200, snapHue: (h) => h, moves: (l) => !!l && ['breathing', 'rainbow', 'fade', 'wave'].indexOf(l.kind) >= 0, setDecor() {},
        },
        // the processor and memory line in the log: its own test is in tests/test_model.js
        // BMW's SDK guard: its own test is in tests/test_model.js
        './mc_sdkguard': { guard: (lg) => { calls.guard = (calls.guard || 0) + 1; calls.guardLog = lg; return { units: 0, unsubscribe: 0 }; } },
        './mc_stats': { stats: () => { calls.stats = (calls.stats || 0) + 1; return () => {}; } },
        // the Home tiles' pictures: their files are checked in tests/test_static.js; here stand-in pictures (opts.noTiles: none)
        './mc_tiles': { pictures: () => (opts.noTiles ? {} : { lights: { id: 1 }, drive: { id: 2 }, modes: { id: 3 }, car: { id: 4 }, trips: { id: 5 }, exhaust: { id: 6 } }),
            emblem: () => (opts.noTiles ? null : { id: 7, emblem: true }), EW: 292, EH: 120 },
        './mc_carsays': { turnOf: () => null, doorsOf: () => [], DAY_NIGHT: { TAG: 1, NACHT: 2 } },
        // the cluster photo album: its own code, not run here (a stand-in that stays off)
        './cluster_park_signals': { withParkEvidence: Car => Car, SPEED: 'de.bmw.infotainment.vehicle.Vehicle2', GEAR: 'de.bmw.infrastructure.VehicleInformation', parse: (f, v) => v },
        // the outside lights: Ambient config's lamps (their own test is tests/test_exterior.js); here a stand-in that records
        './lamps': { Lamps: class Lamps extends EventEmitter {
            constructor(o) { super(); const x = calls.lamps = { made: 1, plays: [], stops: 0, finds: 0, o }; this.x = x; this.kind = null; this.kindName = null; this.running = null; this.note = null; this.beat = null; }
            find() { this.x.finds++; this.kind = opts.lampKind === undefined ? 'fn' : opts.lampKind; this.kindName = 'body controller light functions'; return Promise.resolve(this.kind); }
            play(seq, o) { this.x.plays.push({ seq, o }); this.running = 'sequence'; this.beat = 0; return Promise.resolve(); }
            _held(fn) { this.x.checks = (this.x.checks || 0) + 1; return Promise.resolve(null); }
            stop() { this.x.stops++; this.running = null; this.beat = null; }
        } },
        ...(gauge ? {'./cluster_performance': {createPerformanceControl: (ctx,car,o)=>realPerformance(ctx,car,Object.assign({},o,{
            start:worker=>{
                gauge.starts++;gauge.worker=worker;worker.onReady();
                return {stop:()=>{gauge.stops++;worker.onStopped('Off');}};
            }
        }))}} : {}),
        './cluster_album_control': { createAlbumControl: album ?
            (ctx,car,changed,o) => realAlbum(ctx,car,changed,Object.assign({},o,{start:worker=>{
                album.starts++;album.worker=worker;worker.onReady();
                return {stop:()=>{album.stops++;worker.onStopped();}};
            }})) : () => ({ enabled: () => false, status: () => 'Off', toggle() {}, stop() {} }) },
        // the exhaust flap: its own test is tests/test_exhaust.js; here a stand-in that records what the page asks
        './mc_exhaust': { exhaust: (c, car, changed) => {
            const f = calls.flap = { presses: [], arms: [], armed: !!opts.flapArmed, selected: 'OEM' };
            return {
                armed: () => f.armed,
                press: (m) => { f.presses.push(m); f.selected = m; return Promise.resolve(null); },
                setArmed: (on) => { f.arms.push(on); f.armed = !!on; return Promise.resolve(null); },
                view: () => {
                    const v = Object.assign({ requested: 'OEM', accepted: null, confirmed: f.armed ? 'OEM' : 'UNKNOWN', comm: 'OK', busy: false,
                        error: null, simulated: !f.armed, blocked: false, dme: f.armed ? '0F1234' : null, armed: f.armed, selected: f.selected,
                        desired: f.selected === 'DRIVE' ? 'OEM' : f.selected, note: null, panicked: false }, opts.flapView || {});
                    // mc_exhaust.js's flapNow: read back, else the mode the engine unit accepted
                    const known = ['OPEN', 'CLOSED', 'OEM'];
                    if (v.flap === undefined) {
                        v.flap = known.indexOf(v.confirmed) >= 0 ? v.confirmed : v.accepted === true && known.indexOf(v.requested) >= 0 ? v.requested : null;
                        v.flapBy = known.indexOf(v.confirmed) >= 0 ? 'read' : v.flap ? 'accepted' : v.accepted === false ? 'refused' : 'none';
                    }
                    return v;
                },
            };
        } },
    };
    // opts.real (tests/preview_id8.js): the kit's own widgets, canvas, fonts and packs draw, so a frame is a picture
    if (opts.real) {
        const KIT = path.join(__dirname, '..', 'kit', 'runtime');
        ['gauges', 'canvas', 'fonts', 'pack', 'i18n'].forEach((k) => { stubs['./kit/' + k] = require(path.join(KIT, k)); });
        // (the Health page's numbers: this computer's own, read when the page draws)
        stubs['./kit/appmem'] = require(path.join(KIT, 'appmem'));
        // Home's own pictures (the tiles, the emblem), drawn from their files
        stubs['./kit/record'] = require(path.join(KIT, 'record'));
        const realTiles = () => require(path.join(APP, 'mc_tiles'));
        stubs['./mc_tiles'] = { pictures: () => realTiles().pictures(), emblem: () => realTiles().emblem(), EW: 292, EH: 120 };
        stubs['./wallpaper_data'] = require(path.join(APP, 'wallpaper_data'));
        const realWall = () => require(path.join(APP, 'wallpaper'));
        stubs['./wallpaper'] = { picture: () => realWall().picture(), get edge() { return realWall().edge; } };
        const realStats = () => require(path.join(APP, 'mc_stats'));
        stubs['./mc_stats'] = { stats: (...a) => realStats().stats(...a), sample: (...a) => realStats().sample(...a) };
    }
    // 230i's own files load for real; every other request from the app folder gets its stand-in
    // the sheets' own pages draw with the kit's sheet helpers, which they require when they first draw
    const KITR = path.join(__dirname, '..', 'kit', 'runtime');
    ['sheet', 'qrlog'].forEach((k) => { if (!stubs['./kit/' + k]) stubs['./kit/' + k] = require(path.join(KITR, k)); });
    // the hook stays on, for requires made while drawing; each harness points it at its own stand-ins
    if (!Module.__mcHook) {
        const origLoad = Module._load;
        Module.__mcHook = { stubs: {} };
        Module._load = function (request, parent, isMain) {
            if (parent && parent.filename && path.dirname(parent.filename) === APP) {
                const st = Module.__mcHook.stubs;
                if (st[request]) return st[request];
                const base = path.basename(request) + (request.endsWith('.js') ? '' : '.js');
                if (request.indexOf('./') === 0 && MINE.indexOf(base) < 0 && REAL.indexOf(base) < 0) throw new Error('unexpected require ' + request);
            }
            return origLoad.apply(this, arguments);
        };
    }
    Module.__mcHook.stubs = stubs;
    MINE.concat(REAL).forEach((f) => { delete require.cache[path.join(APP, f)]; });
    require(path.join(APP, 'main.js'));

    // ---- the kit's ctx ----
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcabin-'));
    const canvas = opts.real ? opts.real.canvas() : new Rec(1600, 520);
    canvas.calls = calls;
    if (opts.sketch) { canvas.sketch = true; canvas.draw = []; }
    const h = { calls, settings, values, canvas, last: null, loops: [], album, gauge, providers:{} };
    const panicFns=[],visFns=[],focusFns=[];
    const signals = {
        loadConfig: i=>({fields:i===SPEED?{statusCarSpeed2:{getter:1}}:{statusGearboxDrive:{getter:1}}}),
        watch(iface, inst, handlers, lg, o) {
            calls.watches.push(iface);
            (h.handlers = h.handlers || {})[iface] = handlers;
            return Promise.resolve(h.providers[iface] = { available:true, proxy: {}, shutdown: () => { calls.shutdowns++; } });
        },
    };
    const ctx = {
        app: new EventEmitter(), settings, log, spec, dataDir, signals,
        ui: { isVisible:()=>album?album.visible:true, hasFocus:()=>album?album.focus:true, onVisible:fn=>visFns.push(fn), onFocus:fn=>focusFns.push(fn), image: (name, cv) => { calls.images++; if (opts.real) { h.last = { texts: [], targets: cv.targets.slice(), buttons: [], panels: [], ops: 0, tabs: null }; return Promise.resolve(opts.real.image(cv)); } if (cv.draw) h.drawn = cv.draw.slice(); h.last = { texts: cv.texts.slice(), targets: cv.targets.slice(), buttons: cv.buttons.slice(), panels: cv.panels.slice(), ops: cv.ops, tabs: cv.tabs }; return Promise.resolve(); } },
        theme: () => THEME,
        canvas: () => (opts.real ? canvas.reset() : canvas),
        loop: (name, fps, fn) => { h.loops.push(fn); return { stop() {} }; },
        onTouch: (fn) => { h.onTouch = fn; },
        onTab: (fn) => { h.onTab = fn; },
        onPanic: (fn) => { panicFns.push(fn); },
        settingsRow: (row) => { (h.rows = h.rows || []).push(row); },
        openSettings: () => { calls.openSettings = (calls.openSettings || 0) + 1; return true; },
        // the kit's own rows (kitpages.js kitRows): Stop all pressed twice, Settings history; sheet() shows a kit page
        kitFirstRows: () => [{ label: 'Stop all', value: () => (calls.stopPressed ? 'Press again to stop every app' : 'Stops every app\'s work on the car'), open: () => { calls.stopPressed = (calls.stopPressed || 0) + 1; return null; } }],
        kitRows: () => [{ label: 'Settings history', value: '0 changes kept', open: () => ({ draw: () => [], title: 'Settings history' }) }],
        sheet: (sh) => { (calls.kitSheets = calls.kitSheets || []).push(sh); return !opts.noKitSheet; },
    };
    h.ctx = ctx;
    h.power = (on) => power && power(on);
    h.panic = on=>panicFns.forEach(fn=>fn(on));
    h.visible = on=>{if(album)album.visible=on;visFns.forEach(fn=>fn('MAIN',on));};
    h.focus = on=>{if(album)album.focus=on;focusFns.forEach(fn=>fn('MAIN',on));};
    h.headlessStarted = opts.headless ? Promise.resolve(stubs._impl.background(ctx)).then(bgd=>{ctx.background=bgd;h.bg=bgd;return bgd;}) : null;
    h.started = h.headlessStarted || Promise.resolve(stubs._impl.background(ctx)).then((bgd) => { ctx.background = bgd; h.bg = bgd; return stubs._impl.start(ctx); });
    const tickAll = () => Promise.resolve(h.loops[0] ? h.loops[0]() : null);
    h.frame = () => tickAll().then(() => new Promise((r) => setImmediate(r)));
    h.tab = (i) => Promise.resolve(h.onTab(i)).then(() => new Promise((r) => setImmediate(r)));
    h.find = (key) => h.last.targets.filter((x) => x.key === key)[0];
    // a tap as the kit routes it: the app's onTouch first (a dial or slider can take it), else the target under it
    h.press = (key) => {
        const t = h.find(key);
        if (!t) throw new Error('no target ' + key + ' (have ' + h.last.targets.map((x) => x.key).join(', ') + ')');
        const x = t.x + t.w / 2, y = t.y + t.h / 2;
        if (h.onTouch && h.onTouch(1, x, y)) { h.onTouch(3, x, y); return Promise.resolve(); }
        return Promise.resolve(t.run()).then(() => new Promise((r) => setImmediate(r)));
    };
    h.touch = (phase, x, y) => h.onTouch(phase, x, y);
    h.settle = (ms) => new Promise((r) => setTimeout(r, ms || 0));
    return h;
}

module.exports = { load, measure, missing, pick, APP, MINE, REAL };
