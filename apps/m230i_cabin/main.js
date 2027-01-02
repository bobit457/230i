'use strict';
/**
 * 230i - the ambient light in any colour, and the car's live values, in BMW M colours at 60 fps.
 *
 * Tabs:
 *   Light   the colour ring and the swatches (M Light Blue, M Blue, M Red ...) for all lights, the upper or the lower
 *           ones; brightness; an effect (solid, breathe, rainbow, fade, wave) and its speed; M split (blue up, red
 *           down); the car's own colour back. Nothing reaches the lights until "Let 230i change the lights" is
 *           pressed and confirmed; from then each pick goes to the car as it is made, and "Switch off" gives every
 *           light back to the car.
 *   Modes   a colour for each driving mode (Sport, Comfort, Eco Pro ...), the light switching with the mode
 *   Drive   engine speed, road speed, gear, oil and coolant, the warm-up and its rev guide, g forward and sideways
 *   Car     range and fuel, tyre pressures against the car's targets, the 12 V battery, the outside temperature
 *   Trips   this drive and the ones before it: distance, time, average and top speed, peak g, warm-up time
 *   Exhaust the exhaust flap (mc_exhaust.js), Disarmed until switched on there
 *   Exterior Ambient config's light sequencer for the outside lights (mc_exterior.js): off until switched on there,
 *           plays only parked (P, standing still) with this page on the screen, 30 s at most a press
 * Only the ambient light, the exhaust flap and the outside lights' sequence are ever written to the car, each only after
 * it is switched on in the app; every other page only reads.
 *
 * The light engine is Ambient config's (cauliflowermossgrape/idrive7-apps, MIT; see NOTICE), run from mc_bg.js.
 */
const mgu = require('./kit/mgu');
// BMW's SDK fails by itself at the start (the car's units: its vehicle data isn't given to home-made apps) and at the
// end (pwfStatus): one quiet line instead of an unhandled rejection (mc_sdkguard.js). Before mgu.run builds the app.
require('./mc_sdkguard').guard(mgu.log);
const KG = require('./kit/gauges');
// the pages' widgets: the kit's on Home, the Pit Wall look's on every other page (render sets G for the page it draws)
const PW = require('./mc_pitwall');
const PG = PW.widgets(KG);
let G = KG;
const { withAlpha } = require('./kit/canvas');
const S = require('./scenes');
const M = require('./mc_model');
const U = require('./mc_units');
const { background } = require('./mc_bg');
const { exhaust } = require('./mc_exhaust');
const { exteriorLights, drawExterior } = require('./mc_exterior');   // (its sequencer made after Home's first frame, 1.1.11)
const tiles = require('./mc_tiles');           // the Home tiles' pictures, read from their files when first drawn
const { healthSheet } = require('./mc_health'); // Settings > Health
const { tripSheet } = require('./mc_trips');    // Settings > Trip summary (1.1.11)
const { settingsPage } = require('./mc_settings');   // (1.1.14) 230i's own Settings page on iDrive 8
const SL = require('./mc_shortlog');            // Settings > QR log: short

const { W, H, TABS, P, RING, SLIDER } = M;
const M_STRIPE = ['#1eaaff', '#0046ff', '#ff0018'];   // M light blue, M blue, M red
const NEON_GRAD = ['#2f9bff', '#7a2bd6', '#eb1e3c'];           // neon blue -> purple -> red
// Neon / night palette (the app themes its own pages with this; the kit files are untouched)
const NEON = {
    name: 'Neon Night',
    bg: '#03040a', panelTop: '#0a1020', panelBottom: '#05080f', panelEdge: '#1b2a45',
    tab: '#eaf4ff', track: '#0e1420', tick: '#39506e', text: '#eaf4ff', dim: '#7f93b0',
    accent: '#2f9bff', accent2: '#6fc0ff', ok: '#2f9bff', warn: '#ffb020', crit: '#eb1e3c', cold: '#3db6ff',
    glow: '#2f9bff55', stripes: NEON_GRAD, oil: '#eb1e3c',
    bar: '#2f9bff', hang: '#6fc0ff', sel: '#2f9bff', selText: '#eaf4ff', marker: '#6fc0ff',
    ramp: ['#103a6e', '#2f9bff', '#8fe0ff'],
    hotRamp: ['#1f5fd0', '#2f9bff', '#7a2bd6', '#eb1e3c'],
};

/** A small tile glyph drawn from kit primitives (no image assets). */
function homeGlyph(cv, kind, cx, cy, s, c, acc) {
    const lw = Math.max(4, Math.round(s / 12));
    if (kind === 'bulb') {
        cv.arc(cx, cy - s * 0.06, s * 0.30, s * 0.42, 0, 360, c);
        cv.fillRect(cx - s * 0.12, cy + s * 0.34, s * 0.24, s * 0.12, c);
    } else if (kind === 'gauge') {
        cv.arc(cx, cy, s * 0.34, s * 0.44, 0, 360, c);
        cv.line(cx, cy, cx + s * 0.30, cy - s * 0.18, lw, acc);
        cv.circle(cx, cy, lw, c);
    } else if (kind === 'modes') {
        cv.text('M', cx, cy + s * 0.34, s * 0.95, c, { align: 'center', font: 'bold' });
    } else if (kind === 'car') {
        cv.roundRect(cx - s * 0.5, cy - s * 0.02, s * 1.0, s * 0.42, s * 0.12, c);
        cv.roundRect(cx - s * 0.30, cy - s * 0.34, s * 0.60, s * 0.36, s * 0.10, c);
        cv.circle(cx - s * 0.30, cy + s * 0.44, s * 0.14, c);
        cv.circle(cx + s * 0.30, cy + s * 0.44, s * 0.14, c);
    } else if (kind === 'stop') {
        cv.arc(cx, cy + s * 0.04, s * 0.34, s * 0.44, 0, 360, c);
        cv.fillRect(cx - s * 0.1, cy - s * 0.52, s * 0.2, s * 0.14, c);
        cv.line(cx, cy + s * 0.04, cx + s * 0.22, cy - s * 0.16, lw, acc);
    }
}
const TPMS = 'de.bmw.infotainment.vehicle.TPMS';
const TYRES = [['FL', 'Front left'], ['FR', 'Front right'], ['RL', 'Rear left'], ['RR', 'Rear right']];
const CAR_DRAW_MS = 500;            // the Car and Trips pages: values that change slowly, drawn twice a second at most
const MOVE_DRAW_MS = 250;           // a moving effect's preview on the Light page: four a second (the lights' writes share the thread)
const EXT_DRAW_MS = 100;            // the Exterior page: its preview steps a beat every 200 ms at the quickest
const POKED_MS = 5600;              // after a touch: every frame drawn this long (a pressed button lights, a confirm button's
                                    // Confirm shows and, after 5 s, goes again; the kit arms it without the app knowing)

mgu.run({
    background,
    async start(ctx) {
        const { ui, settings, log } = ctx;
        const bg = ctx.background || await background(ctx);
        const {car, albumControl, performanceControl} = bg.getScreenSession();
        let wall = null;
        let WALL_EDGE = '#c4c4c4';
        try { const wp = require('./wallpaper'); wall = wp.picture(); WALL_EDGE = wp.edge || WALL_EDGE; } catch (e) { wall = null; log.warn('wallpaper: ' + ((e && e.message) || e)); }
        // the tiles' pictures (mc_tiles.js); a tile without one keeps its drawn glyph
        let tilePics = {};
        try { tilePics = tiles.pictures(); } catch (e) { tilePics = {}; log.warn('tiles: ' + ((e && e.message) || e)); }
        let emblem = null;
        try { emblem = tiles.emblem(); } catch (e) { emblem = null; log.warn('emblem: ' + ((e && e.message) || e)); }
        const units = () => settings.get('units');
        // the Pit Wall look's lettering (mc_pitwall.js): the kit's own fonts where it could not be given
        const pwFonts = PW.fonts(log);
        let view = null;            // where the page was drawn on the screen (mc_pitwall.js layout): a touch is read back through it
        let page = P.home, part = 'all', dirty = true, drawnAt = 0, pokedAt = 0, drawnWide = false;
        // Home uses the whole screen where the kit puts the frame full screen (cv.place): drawn again when that changes
        // (the renderer came, the screen shown), as the last frame was drawn for the other
        const wideNow = () => { const d = ctx.display; return !!(d && typeof d.active === 'function' && d.active() && d.place && d.place.full); };
        // the exhaust flap (mc_exhaust.js): nothing goes to the car until it is Armed on the Exhaust page
        // (each change also told to Settings > Trip summary, mc_trips.js: how often it was switched, how long open)
        let flapView = null;
        const flap = exhaust(ctx, car, () => { dirty = true; if (bg.trips && flapView) bg.trips.flap(flapView()); });
        flapView = () => flap.view();
        // Settings: Health (the processor, memory and the last errors) and the short QR log, above the kit's own rows
        const logFile = require('path').join(ctx.dataDir || '.', ((ctx.spec && ctx.spec.id) || 'm230i_cabin') + '.log');
        // (1.1.14: the same rows on 230i's own Settings page, iDrive 8, mc_settings.js)
        const APP_ROWS = [{label:'Cluster Performance',value:()=>performanceControl.status(),open:()=>{
                const {cardSheet}=require('./kit/sheet');
                const fmt=(v,n)=>typeof v==='number'?v.toFixed(n):'--';
                return cardSheet({title:'Cluster Performance',heading:'Pit Wall gauges',subtitle:()=>performanceControl.status(),
                    rows:()=>{const d=performanceControl.snapshot();return [['Boost PSI',fmt(d.boost,1)],['Power HP',fmt(d.hp,0)],['Power source',d.source||'Unavailable']];},
                    note:'Enable while parked, then select Performance in the cluster Content menu. Live gauges continue while driving and when the 230i screen is closed.',
                    actions:()=>[{label:performanceControl.enabled()?'Turn off':'Enable while parked',primary:true,run:()=>{
                        performanceControl.toggle(!!ui&&typeof ui.isVisible==='function'&&ui.isVisible('MAIN')===true);
                    }}]});
            }},
            { label: 'Health', value: 'Processor, memory, last errors', open: () => healthSheet({ file: logFile }) }];
        if (bg.trips) APP_ROWS.push({ label: 'Trip summary', value: 'Modes, exhaust flap, time and distance a drive', open: () => tripSheet(bg.trips, { units }) });
        APP_ROWS.push({ label: 'QR log: short', value: 'Errors and key events, 1 or 2 pages', open: () => {
            const Q = require('./kit/qrlog');
            return Q.qrLogSheet({ file: logFile, app: ctx.spec && ctx.spec.id, version: ctx.spec && ctx.spec.version, title: 'QR log: short',
                text: () => SL.short(Q.logText(logFile)),
                help: ['Errors and key events only.', 'Photograph every page, as with', 'the full QR log below.'] });
        } });
        if (typeof ctx.settingsRow === 'function') APP_ROWS.forEach((r) => ctx.settingsRow(r));
        // the kit's own rows, as its Settings have them: the full QR log and Settings history open the kit's screens,
        // Stop all is pressed twice there and here
        const KIT_ROWS = () => [].concat(typeof ctx.kitFirstRows === 'function' ? ctx.kitFirstRows() : [],
            [{ label: 'QR log', value: 'The app\'s whole log as codes to photograph', open: () => require('./kit/qrlog').qrLogSheet({ file: logFile, app: ctx.spec && ctx.spec.id, version: ctx.spec && ctx.spec.version }) }],
            typeof ctx.kitRows === 'function' ? ctx.kitRows() : []).map((r) => Object.assign({ kit: true }, r));
        // the outside lights' sequencer (mc_exterior.js): nothing goes to the car until it is switched on on its page
        const onScreen = () => !ui || typeof ui.isVisible !== 'function' || (ui.isVisible('MAIN') === true && (typeof ui.hasFocus !== 'function' || ui.hasFocus('MAIN') === true));
        // (made once Home's first frame is out, 1.1.11: the app opens on Home first, the sequencer's part comes after;
        // switched on at the app's start it waits 25 s anyway, AT_START_MS)
        let ext = null;
        const makeExt = () => {
            if (ext) return ext;
            ext = exteriorLights(ctx, car, bg, () => { dirty = true; }, { shown: () => page === P.exterior && onScreen() });
            return ext;
        };
        const eng = () => bg.engineOn();
        const on = () => bg.owner() && !!eng();
        const redraw = () => { dirty = true; if (bg.active) bg.active(); return render(); };
        const rounded = (v) => (G.isNum(v) ? Math.round(v) : null);

        // ---- Settings (iDrive 8): 230i's own page and the pages its rows open (mc_settings.js) ----
        let sheet = null;                   // the page a Settings row opened (P.sheet)
        const SP = settingsPage(ctx, {
            rows: () => APP_ROWS, kit: KIT_ROWS, redraw: () => redraw(),
            page: (what) => { if (what === 'settings') { sheet = null; page = P.settings; } return redraw(); },
            open: (r) => {
                let sh = null;
                try { sh = r.open ? r.open() : null; } catch (e) { log.warn('settings row ' + r.label + ': ' + ((e && e.message) || e)); }
                if (!sh) return redraw();                   // (Stop all: pressed, its words change)
                // the kit's own pages on the kit's screen (its Settings, the sheet in their place); 230i's full screen
                if (r.kit) { if (typeof ctx.sheet === 'function' && ctx.sheet(sh)) return null; sheet = sh; page = P.sheet; return redraw(); }
                sheet = sh; page = P.sheet;
                return redraw();
            },
        });

        // ---- the look (the engine's control.js keeps it in the settings) ----
        const look = () => (eng() ? eng().control.look() : { kind: 'solid', upper: { rgb: [30, 170, 255], bright: 80 }, lower: { rgb: [30, 170, 255], bright: 80 }, speed: 2 });
        const lookOn = () => !!eng() && eng().control.on();
        const setLook = (patch) => { if (on()) eng().control.setLook(patch); return redraw(); };
        const setRgb = (rgb) => setLook(M.withPart(look(), part, rgb, null));
        const setBright = (b) => setLook(M.withPart(look(), part, null, b));

        // ---- the tyres, read only while the Car page shows (Warm-Up's way: its watch shut when hidden) ----
        const tyre = { p: {}, pt: {} };
        const tp = (o, pre, k) => { const r = o && o[pre + k + 'H']; return G.isNum(r) && r < 65532 && r > 0 ? r : null; };
        let tyreSub = null;
        function watchTyres(want) {
            if (want && !tyreSub && ctx.signals && ctx.signals.watch) {
                tyreSub = Promise.resolve(ctx.signals.watch(TPMS, '1', {
                    statusTyrePressure: (v) => TYRES.forEach((k) => { tyre.p[k[0]] = tp(v, 'actualValuePressureTyre', k[0]); dirty = true; }),
                    statusTargetTyrePressure: (v) => TYRES.forEach((k) => { tyre.pt[k[0]] = tp(v, 'targetPressureTyre', k[0]); dirty = true; }),
                }, log, { pollMs: 10000 })).catch((e) => { log.warn('tyres: ' + ((e && e.message) || e)); return null; });
            }
            if (!want && tyreSub) {
                const w = tyreSub; tyreSub = null;
                w.then((r) => r && r.shutdown && r.shutdown()).catch(() => {});
            }
        }

        // ---- drawing ----
        const text = (cv, s, x, y, size, c, o) => cv.text(s, x, y, size, c, o);
        const target = (cv, x, y, w, h, run, key, r) => { if (cv.own && cv.target) cv.target(x, y, w, h, () => { run(); return redraw(); }, key, r || 6); };
        function wrap(cv, s, x, y, w, size, c, gap) {
            const lines = [];
            s.split(' ').forEach((word) => {
                const last = lines.length - 1, joined = last >= 0 ? lines[last] + ' ' + word : word;
                if (last >= 0 && cv.textWidth(joined, size) <= w) lines[last] = joined; else lines.push(word);
            });
            lines.forEach((l, i) => text(cv, l, x, y + i * (gap || size + 8), size, c));
            return lines.length;
        }

        function status(cv, t, x, y) {
            const e = eng();
            if (!bg.owner()) return text(cv, 'The ambient light is the car\'s own. Nothing is sent to it.', x, y, 20, t.dim);
            if (bg.others.comfort) return text(cv, 'IterioDev\'s Comfort has its ambient colour on: 230i stands aside.', x, y, 20, t.crit);
            if (!e) return text(cv, 'Starting the light engine...', x, y, 20, t.dim);
            const l = e.lights, n = l.lights.length;
            const s = l.state === 'finding' ? 'Looking for the car\'s lights...'
                : l.state === 'none' ? 'The body module did not answer yet (it is asked again every 2 minutes)'
                    : l.state === 'car' ? 'The car\'s own colour is on'
                        : l.blind ? 'Live in the car: one colour on all lights' : 'Live in the car: ' + n + ' lights';
            text(cv, s, x, y, 20, l.state === 'none' ? t.warn : l.state === 'ours' ? t.text : t.dim);
            if (l.error && l.state !== 'none') text(cv, l.error, x, y + 26, 18, t.warn);
            return null;
        }

        function drawRing(cv, t, lk, live) {
            const c = M.partOf(lk, part), rgb = c.rgb, b = c.bright;
            cv.arc(RING.cx, RING.cy, RING.r, RING.R, 0, 360, '#ff0000',
                { ramp: ['#ff0000', '#ffff00', '#00ff00', '#00ffff', '#0000ff', '#ff00ff', '#ff0000'], rampFrom: 0, rampTo: 360 });
            if (!live) cv.arc(RING.cx, RING.cy, RING.r - 1, RING.R + 1, 0, 360, withAlpha(t.bg, 0.6));
            cv.circle(RING.cx, RING.cy, RING.r - 18, M.hex(M.shade(rgb, b)));
            cv.arc(RING.cx, RING.cy, RING.r - 18, RING.r - 16, 0, 360, withAlpha('#ffffff', 0.25));
            const fg = G.onColour(M.hex(M.shade(rgb, b)));
            text(cv, String(Math.round(b)) + '%', RING.cx, RING.cy + 16, 44, fg, { align: 'center', font: 'num' });
            text(cv, part === 'all' ? 'All lights' : part === 'upper' ? 'Upper lights' : 'Lower lights', RING.cx, RING.cy - 44, 20, fg, { align: 'center' });
            const sat = (Math.max.apply(null, rgb) - Math.min.apply(null, rgb)) / Math.max(1, Math.max.apply(null, rgb));
            if (sat > 0.3) {
                const pt = M.ringPoint(S.hueOf(rgb));
                cv.circle(pt[0], pt[1], 25, '#ffffff');
                cv.circle(pt[0], pt[1], 19, M.hex(rgb));
            }
        }

        // Lights has two parts, Interior (the ambient light) and Exterior (the outside lights' sequencer): this switch on both
        function lightsPart(cv, t, x, w) {
            G.segment(cv, t, x, 52, w, 42, [
                { label: 'Interior', on: page === P.light, key: 'lights-interior', run: () => { page = P.light; return redraw(); } },
                { label: 'Exterior', on: page === P.exterior, key: 'lights-exterior', run: () => { page = P.exterior; return redraw(); } },
            ]);
        }
        function drawLight(cv, t) {
            const lk = look(), live = on();
            G.panel(cv, t, 24, 44, 560, 468, 'Colour');
            lightsPart(cv, t, 368, 200);             // top right of the Colour panel
            drawRing(cv, t, lk, live);
            G.panel(cv, t, 600, 44, 976, 468, 'Ambient light');
            if (!live) {
                wrap(cv, '230i can set any colour on your ambient light, a look for each driving mode and soft effects. ' +
                    'Each colour you pick then goes to the car at once. Only one ambient app at a time: if Ambient config or ' +
                    'IterioDev\'s Ambient Light is installed, remove it first, or the two will fight over the lights.', 632, 116, 900, 22, t.text, 32);
                G.button(cv, t, 632, 300, 520, 64, 'Let 230i change the lights', () => bg.setOwner(true).then(redraw),
                    { primary: true, confirm: true, key: 'owner-on' });
                text(cv, 'Press twice: the second press confirms.', 632, 396, 18, t.dim);
                status(cv, t, 632, 480);
                return;
            }
            const e = eng(), comfort = bg.others.comfort;
            G.segment(cv, t, 632, 84, 500, 52, M.PARTS.map((p) => ({ label: p[1], on: part === p[0], key: 'part-' + p[0], run: () => { part = p[0]; return redraw(); } })));
            if (lookOn()) G.button(cv, t, 1152, 84, 392, 52, 'Car\'s own colour', () => { e.control.carColour(); return redraw(); }, { key: 'car-colour' });
            else G.button(cv, t, 1152, 84, 392, 52, 'Turn my colour on', () => setLook({}), { primary: true, key: 'look-on' });
            G.segment(cv, t, 632, 152, 912, 52, M.EFFECTS.map((f) => ({ label: f[1], on: lk.kind === f[0], key: 'fx-' + f[0], busy: comfort,
                run: () => setLook({ kind: f[0] }) })));
            // brightness
            const c = M.partOf(lk, part), bx = M.sliderX(c.bright);
            text(cv, 'Brightness', SLIDER.x, SLIDER.y - 10, 20, t.dim);
            cv.roundRect(SLIDER.x, SLIDER.y + 12, SLIDER.w, 12, 6, withAlpha('#ffffff', 0.14));
            cv.rampRect(SLIDER.x, SLIDER.y + 12, Math.max(12, bx - SLIDER.x), 12, 6, [M.hex(M.shade(c.rgb, 5)), M.hex(c.rgb)]);
            cv.circle(bx, SLIDER.y + 18, 20, withAlpha(t.bg, 0.8));
            cv.circle(bx, SLIDER.y + 18, 16, '#ffffff');
            // swatches
            const sel = M.swatchOf(c.rgb);
            M.swatchRects().forEach((r) => {
                const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
                if (sel === r.name) cv.circle(cx, cy, r.w / 2 + 6, '#ffffff');
                cv.circle(cx, cy, r.w / 2, M.hex(r.rgb));
                text(cv, r.name, cx, r.y + r.h + 24, 16, sel === r.name ? t.text : t.dim, { align: 'center' });
                if (!comfort) target(cv, r.x - 8, r.y - 8, r.w + 16, r.h + 40, () => setRgb(r.rgb), 'sw-' + r.name, r.w / 2);
            });
            // the last row: M split, the speed of a moving effect, switch off
            G.button(cv, t, 632, 430, 250, 48, 'M split', () => setLook({ kind: 'solid',
                upper: { rgb: M.M_SPLIT.upper.slice(), bright: lk.upper.bright }, lower: { rgb: M.M_SPLIT.lower.slice(), bright: lk.lower.bright } }),
            { key: 'm-split', busy: comfort });
            if (e.lights.state === 'none') {
                G.button(cv, t, 898, 430, 380, 48, 'Look for the lights again', () => e.lookAgain().then(redraw), { key: 'look-again' });
            } else if (S.moves(lk)) {
                G.segment(cv, t, 898, 430, 380, 48, M.SPEEDS.map((s) => ({ label: s[1], on: (lk.speed || 2) === s[0], key: 'sp-' + s[0], run: () => setLook({ speed: s[0] }) })));
            } else {
                text(cv, 'Changes go to the car as you pick them', 898, 462, 18, t.dim);
            }
            G.button(cv, t, 1294, 430, 250, 48, 'Switch off', () => bg.setOwner(false).then(redraw), { confirm: true, key: 'owner-off', color: t.warn });
            status(cv, t, 632, 500);
        }

        function drawModes(cv, t) {
            const live = on(), e = eng(), lk = look();
            G.panel(cv, t, 24, 44, 1552, 468, 'Colour by driving mode');
            if (!live) {
                text(cv, 'Switch the light on in the Light tab first: this page then sets a colour for each driving mode.', 56, 120, 22, t.dim);
                return;
            }
            const follow = settings.get('follow') !== false;
            G.button(cv, t, 56, 84, 330, 48, follow ? 'By driving mode: on' : 'By driving mode: off', () => settings.set('follow', !follow, 'user'), { primary: follow, key: 'tog-follow' });
            const pulse = settings.get('sportPulse') === true, welcome = settings.get('welcome') === true;
            G.button(cv, t, 402, 84, 250, 48, 'Sport pulse', () => settings.set('sportPulse', !pulse, 'user'), { primary: pulse, key: 'tog-pulse' });
            G.button(cv, t, 668, 84, 280, 48, 'Welcome sweep', () => settings.set('welcome', !welcome, 'user'), { primary: welcome, key: 'tog-welcome' });
            const now = bg.ambient.mode(), modes = bg.ambient.modes().slice(0, 5);
            modes.forEach((m, i) => {
                const y = 152 + i * 70, cur = m === now || m === (bg.ambient.variant && bg.ambient.variant()) || m === (bg.ambient.mActive && bg.ambient.mActive());
                const ml = e.control.modeLook(m), orig = e.control.modeOriginal(m);
                if (cur) { cv.circle(70, y + 26, 9, t.sel || t.accent); }
                text(cv, M.MODE_NAMES[m] || m, 92, y + 34, 24, cur ? t.text : t.dim);
                G.segment(cv, t, 340, y, 420, 52, [
                    { label: 'My colour', on: !ml && !orig, key: 'mode-' + m + '-own', run: () => { e.control.setModeLook(m, null); return redraw(); } },
                    { label: 'BMW\'s', on: orig, key: 'mode-' + m + '-bmw', run: () => { e.control.setModeLook(m, 'original'); return redraw(); } },
                ]);
                const sel = ml ? M.swatchOf(ml.upper.rgb) : null;
                M.SWATCHES.forEach((s, k) => {
                    const cx = 812 + k * 92, cy = y + 26;
                    if (sel === s[0]) cv.circle(cx, cy, 29, '#ffffff');
                    cv.circle(cx, cy, 24, M.hex(s[1]));
                    target(cv, cx - 36, cy - 32, 72, 64, () => e.control.setModeLook(m, M.solidLook(s[1], lk.upper.bright, lk.speed)), 'mode-' + m + '-' + k, 30);
                });
            });
            if (!modes.length) text(cv, 'Waiting for the car to say its driving mode...', 92, 190, 22, t.dim);
        }

        function drawDrive(cv, t) {
            const d = car.data(), u = units(), e = bg.engine;
            const red = e.redline(), max = e.scaleMax();
            G.panel(cv, t, 24, 44, 560, 468, 'Engine speed');
            G.radial(cv, t, 304, 300, 196, { value: d.rpm, min: 0, max, ticks: Math.round(max / 500), majorEvery: 2, tickDiv: 1000, label: 'RPM',
                limit: red, zones: [{ from: red, to: max, color: 'crit' }] });
            // speed and gear
            G.panel(cv, t, 600, 44, 440, 468, d.demo ? 'Speed (demo data)' : 'Speed');
            const sp = U.speed(d.speed, u);
            G.readout(cv, t, 820, 96, { value: G.isNum(sp) ? Math.round(G.smooth('spd', sp)) : null, size: 150, align: 'center' });
            text(cv, U.speedUnit(u), 820, 254, 28, t.dim, { align: 'center' });
            G.gear(cv, t, 820, 476, { gear: d.gear, stage: d.stage, size: 200 });
            // temperatures, the warm-up, g
            G.panel(cv, t, 1056, 44, 520, 468, 'Warm-up');
            const lo = u === 'metric' ? [40, 150] : [100, 300];
            G.bar(cv, t, 1080, 80, 472, 100, { label: 'Oil', value: rounded(U.temp(d.oil, u)), min: lo[0], max: lo[1], unit: U.tempUnit(u), color: 'oil' });
            G.bar(cv, t, 1080, 190, 472, 100, { label: 'Coolant', value: rounded(U.temp(d.coolant, u)), min: lo[0], max: lo[1], unit: U.tempUnit(u), color: 'cold' });
            const warm = Number(settings.get('warmOil')) || 80, w = M.warmState(d.oil, d.coolant, warm);
            G.pill(cv, t, 1080, 304, 472, 44, w.text, { color: w.tone === 'ok' ? 'accent2' : w.tone });
            const guide = M.revGuide(d.oil, warm, e.value('coldLimit', { diesel: 3000, petrol: 3500 }), red);
            if (w.state === 'cold' || w.state === 'warming') text(cv, 'Keep under ' + M.commas(guide) + ' rpm until the oil is warm', 1080, 384, 20, t.text);
            else text(cv, 'The oil counts as warm from ' + (u === 'metric' ? warm + ' °C' : rounded(U.temp(warm, u)) + ' °F (' + warm + ' °C)'), 1080, 384, 20, t.dim);
            const gf = (v) => (G.isNum(v) ? (v >= 0 ? '+' : '') + v.toFixed(2) : '--');
            text(cv, 'G forward ' + gf(d.gLong) + '   G sideways ' + gf(d.gLat), 1080, 430, 20, t.dim);
            text(cv, 'Only reads the car', 1080, 490, 16, withAlpha(t.dim, 0.8));
        }

        function drawCar(cv, t) {
            const v = bg.live, u = units(), now = Date.now();
            const val = (k) => (M.stale(v.at[k], now, 60000) ? null : v[k]);
            G.panel(cv, t, 24, 44, 760, 228, 'Range and fuel');
            G.readout(cv, t, 56, 96, { label: 'Range', value: rounded(U.dist(val('range'), u)), unit: U.distUnit(u), size: 64 });
            G.readout(cv, t, 420, 96, { label: 'Fuel', value: rounded(val('fuel')), unit: '%', size: 64 });
            G.panel(cv, t, 24, 284, 760, 228, 'Car');
            G.readout(cv, t, 56, 330, { label: '12 V battery', value: rounded(val('soc12')), unit: '%', size: 64 });
            G.readout(cv, t, 420, 330, { label: 'Outside', value: rounded(U.temp(val('outside'), u)), unit: U.tempUnit(u), size: 64 });
            G.panel(cv, t, 800, 44, 776, 468, 'Tyre pressure, against the car\'s target');
            TYRES.forEach((k, i) => {
                const x = 832 + (i % 2) * 370, y = 116 + Math.floor(i / 2) * 184, s = M.tyreState(tyre.p[k[0]], tyre.pt[k[0]]);
                text(cv, k[1], x, y, 20, t.dim);
                text(cv, s.pct === null ? '--' : String(s.pct), x, y + 80, 64, s.state === 'low' ? t.crit : s.state === 'high' ? t.warn : t.text, { font: 'num' });
                if (s.pct !== null) text(cv, '%', x + cv.textWidth(String(s.pct), 64, { font: 'num' }) + 8, y + 80, 28, t.dim);
                text(cv, s.state === 'low' ? 'Low' : s.state === 'high' ? 'High' : s.state === 'ok' ? 'OK' : 'No reading yet', x, y + 116, 20,
                    s.state === 'low' ? t.crit : s.state === 'high' ? t.warn : t.dim);
            });
            text(cv, 'The car\'s own tyre warning always comes first. Only reads the car.', 832, 490, 16, t.dim);
        }

        function drawTrips(cv, t) {
            const u = units(), list = bg.drives.drives(), d = list[0];
            G.panel(cv, t, 24, 44, 760, 468, d && d.live ? 'This drive' : 'Last drive');
            if (!d || !d.s) { text(cv, 'Each drive shows here once the engine has run.', 56, 120, 22, t.dim); }
            else {
                const s = d.s, mv = G.isNum(s.moving) ? s.moving * 1000 : null;
                const rows = [['Distance', U.dist(s.km, u), U.distUnit(u), 1], ['Moving', null, U.clock(mv), 0],
                    ['Average', U.speed(s.vAvg, u), U.speedUnit(u), 0], ['Top speed', U.speed(s.vMax, u), U.speedUnit(u), 0]];
                rows.forEach((r, i) => {
                    const x = 56 + (i % 2) * 360, y = 96 + Math.floor(i / 2) * 150;
                    if (r[1] === null && r[0] === 'Moving') G.readout(cv, t, x, y, { label: r[0], text: r[2], size: 64 });
                    else G.readout(cv, t, x, y, { label: r[0], value: G.isNum(r[1]) ? Number(r[1].toFixed(r[3])) : null, decimals: r[3], unit: r[2], size: 64 });
                });
                const g2 = (v) => (G.isNum(v) ? v.toFixed(2) : '--');
                text(cv, 'Peak g: forward ' + g2(s.gFwd) + ', braking ' + g2(s.gBrake) + ', sideways ' + g2(s.gSide), 56, 420, 20, t.text);
                text(cv, G.isNum(s.warm) ? 'Oil warm after ' + U.clock(s.warm * 1000) : 'Started warm, or no oil reading', 56, 456, 20, t.dim);
            }
            G.panel(cv, t, 800, 44, 776, 468, 'Earlier drives');
            const rows = list.slice(1, 7);
            if (!rows.length) text(cv, 'None yet', 832, 120, 20, t.dim);
            rows.forEach((x, i) => {
                const y = 112 + i * 54, s = x.s || {};
                const when = new Date(x.at), day = (when.getMonth() + 1) + '/' + when.getDate() + ' ' + when.getHours() + ':' + ('0' + when.getMinutes()).slice(-2);
                text(cv, day, 832, y, 20, t.dim);
                const km = U.dist(s.km, u);
                text(cv, (G.isNum(km) ? km.toFixed(1) : '--') + ' ' + U.distUnit(u), 1040, y, 20, t.text);
                const top = U.speed(s.vMax, u);
                text(cv, 'top ' + (G.isNum(top) ? Math.round(top) : '--') + ' ' + U.speedUnit(u), 1200, y, 20, t.text);
                text(cv, U.clock(G.isNum(s.moving) ? s.moving * 1000 : null), 1440, y, 20, t.dim);
            });
            G.button(cv, t, 1330, 452, 220, 44, 'Clear drives', () => { bg.drives.reset(); return redraw(); }, { confirm: true, key: 'drives-reset', color: t.warn });
        }

        // ---- Home: no tabs at the top (they come with the page a tile opens), the whole screen used ----
        // On iDrive 8 the screen is wider than the 1600 x 520 page the kit scales up (2880 x 764 under the status bar:
        // about 2030 page px wide at the page's scale), so Home reaches into both sides: shownRect is what the screen
        // shows of the page's coordinates, from where the kit put the frame (cv.place). Elsewhere it is the page.
        const HOME_TILES = [
            { label: 'Lights', page: P.light, sub: 'Ambient colour', glyph: 'bulb', pic: 'lights' },
            { label: 'Drive', page: P.drive, sub: 'Revs \u00b7 boost \u00b7 g', glyph: 'gauge', pic: 'drive' },
            { label: 'Modes', page: P.modes, sub: 'Colour by mode', glyph: 'modes', pic: 'modes' },
            { label: 'Car', page: P.car, sub: 'Range \u00b7 tyres', glyph: 'car', pic: 'car' },
            { label: 'Trips', page: P.trips, sub: '0-60 \u00b7 drive log', glyph: 'stop', pic: 'trips' },
            { label: 'Exhaust', page: P.exhaust, sub: null, glyph: 'stop', pic: 'exhaust' },
        ];
        const openPage = (pidx) => { page = pidx; watchTyres(page === P.car); };
        // the flap's state in a word, for its tile (the Exhaust page says it in full)
        function flapWord(v) {
            if (!v.armed) return 'Off';
            if (v.panicked) return 'Stop all: car\u0027s own';
            const w = FLAP_WORD[v.flap || v.desired] || 'Not known';
            return v.selected === 'DRIVE' ? 'Drive mode: ' + w : w;
        }
        function drawHome(cv, t) {
            const R = M.shownRect(cv.place), L = R.x0, RW = R.x1 - R.x0, T = R.top;
            // the M logo background as it is, the rest of the screen in its own grey, so it runs edge to edge (on iDrive 8
            // up through the header row too: Home has none, render)
            const T0 = Math.min(T, 0);
            if (wall) { cv.fillRect(L, T0, RW, H - T0, WALL_EDGE); cv.picture(wall, 0, 0, W, H, 0); }
            else cv.card(L, T0, RW, H - T0, 0, [[0, '#0a1422'], [1, '#04070e']]);
            const margin = 30, top = T + 14;
            // (1.1.15) Bo's car and its 230i badge alone, where the blue-to-red square and the 230i title were
            if (emblem) {
                const ew = Math.round(84 * tiles.EW / tiles.EH);
                // (straight on the M logo background, no card behind it: Bo's choice)
                cv.picture(emblem, L + margin, top + 4, ew, 84, 0);
            } else {
                if (wall) cv.roundRect(L + margin - 8, top - 4, 224, 100, 18, withAlpha('#060b16', 0.72));
                cv.rampRect(L + margin + 8, top + 6, 58, 54, 4, NEON_GRAD, L + margin + 8, 58);
                text(cv, '230i', L + margin + 78, top + 48, 42, t.text, { font: 'bold' });
                text(cv, 'M Edition', L + margin + 80, top + 80, 22, t.dim);
            }
            // top right: Settings (the header's Settings tab, which Home has not), then Bo's cluster photo album switch (PR #2)
            const setOn = !!(cv.own && R.free);             // (1.1.14: opens 230i's own Settings)
            const sw0 = setOn ? 220 : 0, aw = 560, ax = R.x1 - margin - aw - (setOn ? sw0 + 20 : 0);
            if (wall) cv.roundRect(ax - 6, top, aw + 12, 62, 31, withAlpha('#060b16', 0.72));   // dark behind it: it reads on the grey
            G.button(cv, t, ax, top + 6, aw, 50, albumControl.enabled() ? 'Cluster Photo Album: On' : 'Cluster Photo Album: Off', () => { albumControl.toggle(page === P.home && !!ui && typeof ui.isVisible === 'function' &&
                    ui.isVisible('MAIN') === true && (typeof ui.hasFocus !== 'function' || ui.hasFocus('MAIN') === true)); return redraw(); },
                { key: 'cluster-photo-toggle', confirm: !albumControl.enabled() });
            text(cv, albumControl.status(), ax + aw / 2, top + 84, 17, t.dim, { align: 'center' });
            if (setOn) {
                const sx = R.x1 - margin - sw0;
                if (wall) cv.roundRect(sx - 6, top, sw0 + 12, 62, 31, withAlpha('#060b16', 0.72));
                G.button(cv, t, sx, top + 6, sw0, 50, 'Settings', () => { sheet = null; openPage(P.settings); return redraw(); }, { key: 'home-settings' });
            }
            // the tiles: as many as fit across, each its picture (the name is in the art) with its line under it, in the
            // middle of the room under the top row
            const n = HOME_TILES.length, gutter = 20, tw = Math.floor((RW - 2 * margin - (n - 1) * gutter) / n);
            const side = Math.min(tw - 10, 310), th = side + 52, r = Math.round(side * 0.12);
            const rowEnd = top + 96, ty = Math.max(rowEnd, Math.round(rowEnd + (H - 6 - rowEnd - th) / 2));
            const v = flap.view();
            HOME_TILES.forEach((tile, i) => {
                const x = L + margin + i * (tw + gutter), cx = x + tw / 2, pic = tilePics[tile.pic], px = cx - side / 2;
                const ex = tile.page === P.exhaust, word = ex ? flapWord(v) : null;
                if (pic) {
                    cv.roundRect(px - 2, ty - 2, side + 4, side + 4, r + 2, withAlpha(ex && v.flap === 'OPEN' && v.armed ? '#eb1e3c' : '#2f9bff', 0.35));
                    cv.picture(pic, px, ty, side, side, 0);                                   // corners rounded in the file
                } else {
                    cv.roundRect(px, ty, side, side, r, withAlpha('#060b16', 0.72));
                    cv.strokeRoundRect(px, ty, side, side, r, 1.5, withAlpha('#2f9bff', 0.45));
                    cv.rampRect(px, ty, side, 10, 5, NEON_GRAD, px, side);
                    homeGlyph(cv, tile.glyph, cx, ty + side * 0.38, side * 0.35, t.text, t.crit);
                    text(cv, tile.label, cx, ty + side - 58, 34, t.text, { align: 'center', font: 'bold' });
                }
                // the tile opens its page (the Exhaust tile's own buttons below it are apart from it)
                target(cv, px, ty, side, side, () => openPage(tile.page), 'home-' + tile.label, r);
                if (!ex) {
                    const sw = cv.textWidth(tile.sub, 18) + 28;                                 // its line, on a dark pill
                    cv.roundRect(cx - sw / 2, ty + side + 10, sw, 30, 15, withAlpha('#060b16', 0.8));
                    text(cv, tile.sub, cx, ty + side + 31, 18, t.text, { align: 'center' });
                    return;
                }
                // the flap's state on the tile, and with the flap switched on (Exhaust page), Open and Car's own here
                const bw = cv.textWidth(word, 18, { font: 'bold' }) + 28;
                cv.roundRect(px + side - bw - 12, ty + 12, bw, 32, 16, withAlpha(v.armed && v.flap === 'OPEN' ? '#eb1e3c' : '#060b16', 0.85));
                text(cv, word, px + side - bw / 2 - 12, ty + 34, 18, t.text, { align: 'center', font: 'bold' });
                if (v.armed && !v.panicked) {
                    const gw = Math.floor((side - 10) / 2);
                    cv.roundRect(px - 4, ty + side + 4, side + 8, 48, 24, withAlpha('#060b16', 0.85));
                    G.button(cv, t, px, ty + side + 8, gw, 40, 'Open', () => flap.press('OPEN').then(redraw), { key: 'home-flap-open', primary: v.selected === 'OPEN' });
                    G.button(cv, t, px + gw + 10, ty + side + 8, gw, 40, 'Car\u0027s own', () => flap.press('OEM').then(redraw), { key: 'home-flap-oem', primary: v.selected === 'OEM' });
                } else {
                    const s2 = v.armed ? 'Stop all is on' : 'Tap to switch it on', sw = cv.textWidth(s2, 18) + 28;
                    cv.roundRect(cx - sw / 2, ty + side + 10, sw, 30, 15, withAlpha('#060b16', 0.8));
                    text(cv, s2, cx, ty + side + 31, 18, t.text, { align: 'center' });
                }
            });
        }

        // ---- the Exhaust page: Engine Config's flap (mc_exhaust.js), Disarmed until switched on here ----
        const FLAP_WORD = { OPEN: 'Open', CLOSED: 'Closed', OEM: 'Car\u0027s own', UNKNOWN: 'Not known' };
        const FLAP_BUTTONS = [['OPEN', 'Open', 'flap-open'], ['CLOSED', 'Close', 'flap-close'], ['OEM', 'Car\u0027s own', 'flap-oem'], ['DRIVE', 'Drive mode', 'flap-drive']];
        function drawExhaust(cv, t) {
            const v = flap.view();
            G.panel(cv, t, 24, 44, 760, 468, 'Exhaust flap');
            const shown = v.armed && !v.simulated ? v.flap : v.confirmed && v.confirmed !== 'UNKNOWN' ? v.confirmed : null;
            const word = shown ? FLAP_WORD[shown] : v.armed ? FLAP_WORD[v.desired] || 'Not known' : 'Simulated';
            text(cv, word, 56, 190, 72, shown === 'OPEN' ? t.crit : t.text, { font: 'bold' });
            const src = !v.armed ? 'Disarmed: nothing is sent to the car'
                : v.panicked ? 'Stop all is on: the car has the flap'
                : v.dme ? 'Armed: the engine unit answers' : 'Armed: looking for the engine unit';
            text(cv, src, 56, 250, 22, v.armed ? t.text : t.dim);
            if (v.armed && v.flapBy === 'accepted') text(cv, 'Accepted by the engine unit (it does not report the position)', 56, 290, 20, t.dim);
            else if (v.armed && v.flapBy === 'refused' && v.desired) text(cv, 'Asked for: ' + (FLAP_WORD[v.desired] || v.desired) + ' (not taken)', 56, 290, 20, t.dim);
            if (v.note) text(cv, v.note.text, 56, 330, 20, v.note.warn ? t.warn : t.dim);
            if (v.armed && v.dme && v.blocked) text(cv, 'This engine unit does not take the flap command', 56, 370, 20, t.warn);
            else if (v.error) text(cv, String(v.error).slice(0, 70), 56, 370, 20, t.warn);
            if (v.busy) text(cv, 'Sending\u2026', 56, 410, 20, t.dim);
            text(cv, 'Only changes the exhaust flap. Everything else here only reads the car.', 56, 480, 18, t.dim);
            G.panel(cv, t, 800, 44, 776, 468, v.armed ? 'Choose' : 'Switch it on');
            if (!v.armed) {
                wrap(cv, '230i can open or close the exhaust flap, give it back to the car, or follow the driving mode ' +
                    '(Sport open, Comfort and Adaptive the car\u0027s own, Eco Pro closed). Above the engine speed set in Settings, ' +
                    'Close hands the flap back to the car. Nothing reaches the car until you switch it on.', 832, 116, 712, 21, t.text, 30);
                G.button(cv, t, 832, 330, 520, 64, 'Let 230i move the exhaust flap', () => flap.setArmed(true).then(redraw),
                    { primary: true, confirm: true, key: 'flap-arm' });
                text(cv, 'Press twice: the second press confirms.', 832, 428, 18, t.dim);
                return;
            }
            FLAP_BUTTONS.forEach((b, i) => {
                const x = 832 + (i % 2) * 362, y = 96 + Math.floor(i / 2) * 96;
                G.button(cv, t, x, y, 346, 72, b[1], () => flap.press(b[0]).then(redraw),
                    { primary: v.selected === b[0], key: b[2], busy: v.panicked && b[0] !== 'OEM' });
            });
            G.button(cv, t, 832, 312, 708, 60, 'Give the flap back and switch off', () => flap.setArmed(false).then(redraw),
                { key: 'flap-disarm', color: t.warn });
            text(cv, 'Hold, open after every start and the Close limit are in Settings.', 832, 420, 18, t.dim);
        }

        // ---- the Exterior page: Ambient config's sequencer (mc_exterior.js), off until switched on here ----
        const drawExt = (cv, t) => { drawExterior(cv, t, makeExt(), G); lightsPart(cv, t, 1360, 200); };   // top right of the car's panel

        const drawSettings = (cv, t) => SP.draw(cv, t, G);
        const drawSheetPage = (cv, t) => { if (sheet) SP.drawSheet(cv, t, G, sheet); else { page = P.settings; SP.draw(cv, t, G); } };
        const PAGES = [drawHome, drawLight, drawModes, drawDrive, drawCar, drawTrips, drawExhaust, drawExt, drawSettings, drawSheetPage];
        let loggedPage = -1;                // the page shown, in the log when it changes (1.1.11: which page a drive had)
        // the side menu (iDrive 8): each page of the tab row, then Settings where the kit can open them
        const RAIL_ITEMS = M.TAB_BAR.map((label, i) => ({ label, key: label.toLowerCase(), page: i }));
        const openRail = (it) => {
            if (it.settings) { sheet = null; page = P.settings; return redraw(); }     // (1.1.14: 230i's own Settings)
            openPage(it.page);
            return redraw();
        };
        async function render() {
            if (page >= TABS.length) page = 0;
            if (page !== loggedPage) { loggedPage = page; log.info('page: ' + TABS[page]); }
            const home = page === P.home, t = home ? NEON : PW.THEME, cv = ctx.canvas(W, H).clear(t.bg);
            const badges = [page === P.drive && car.data().demo && { text: 'DEMO' }];
            if (home) {
                G = KG; view = null;
                PAGES[page](cv, t);
            } else {
                // iDrive 8: the whole screen, the side menu at its left and the page scaled up into the rest (no kit
                // header: bare, as Home); elsewhere the page as it is, under the kit's tab row
                const R = M.shownRect(cv.place), m = PW.layout(R, cv.place);
                if (m) {
                    const items = RAIL_ITEMS.concat([{ label: 'Settings', key: 'settings', settings: true }]);
                    PW.rail(cv, R, page, { items, sel: M.tabOf(page), open: openRail, badge: badges[0] ? 'Demo' : '', KG });
                }
                view = m;
                if (!m && (page === P.settings || page === P.sheet)) { page = P.home; return render(); }
                G = PG;
                try { PAGES[page](PW.mapped(cv, m, pwFonts ? PW.FONTS : null), t); } finally { G = KG; }
            }
            drawnWide = !!(cv.place && cv.place.full);
            // Home has no header at all where the kit runs the screen full (it draws up through that row, and has its own
            // Settings button); on iDrive 8 the inner pages neither (their side menu has the pages); elsewhere each page a
            // tile opens has every tab, Home first (Lights for both its parts)
            if (home || view) { if (cv.chrome) { KG.frame(cv, t, [], -1, []); if (cv.chrome.tabs) cv.chrome.tabs.bare = true; } }
            else KG.frame(cv, t, M.TAB_BAR, M.tabOf(page), badges);
            dirty = false; drawnAt = Date.now();
            await ui.image('MAIN_GFX', cv);
        }

        // ---- touch: the ring and the slider follow a finger (the rest are the kit's buttons) ----
        let drag = null;                    // { what: 'ring' | 'slider', at, x, y, timer }
        const dragApply = () => {
            if (!drag) return null;
            drag.at = Date.now(); clearTimeout(drag.timer); drag.timer = null;
            return drag.what === 'ring' ? setRgb(S.hsv(S.snapHue(M.hueAt(drag.x, drag.y)), 1, 1)) : setBright(M.brightAt(drag.x));
        };
        // a touch on the screen, in the page's own coordinates (on iDrive 8 the inner pages are drawn scaled: view)
        const onPage = (x, y) => (page === P.home ? [x, y] : PW.unmap(view, x, y));
        if (ctx.onTouch) {
            ctx.onTouch((phase, x0, y0) => {
                const xy = onPage(x0, y0), x = xy[0], y = xy[1];
                if (phase === 1) {
                    pokedAt = Date.now();
                    drag = null;
                    if (page !== P.light || !on() || bg.others.comfort) return false;
                    const what = M.ringAt(x, y) ? 'ring' : M.sliderAt(x, y) ? 'slider' : null;
                    if (!what) return false;
                    drag = { what, at: 0, x, y, timer: null };
                    dragApply();
                    return true;
                }
                if (!drag) return false;
                drag.x = x; drag.y = y;
                if (phase === 3) { dragApply(); clearTimeout(drag.timer); drag = null; return true; }
                const wait = drag.at + M.DRAG_MS - Date.now();
                if (wait <= 0) dragApply(); else if (!drag.timer) drag.timer = setTimeout(dragApply, wait);
                return true;
            });
        }
        if (ctx.onTab) ctx.onTab((i) => { page = i; watchTyres(page === P.car); return redraw(); });

        bg.events.on('change', () => { dirty = true; });
        bg.ambient.on('change', () => { dirty = true; });
        bg.others.on('change', () => { dirty = true; });
        settings.onChange(() => { dirty = true; });
        if (typeof ctx.onLayout === 'function') ctx.onLayout(() => { dirty = true; });

        // the Drive page every display frame (its dials glide at 60 fps), 30 a second while the car moves (1.1.11,
        // setting driveFps); the others when something changed. Nothing to draw: the loop looks again a little later
        // (the ms returned), not at every display frame (mc_model.js nextDraw)
        const tick = () => {
            const now = Date.now();
            const d = page === P.drive ? car.data() : null;
            const v = M.nextDraw({ page, now, drawnAt, pokedAt, dirty, pokedMs: POKED_MS,
                speed: d && !d.demo ? d.speed : null, fps: settings.get('driveFps'),
                moves: page === P.light && on() && S.moves(look()), wide: page === P.home && wideNow() !== drawnWide,
                carMs: CAR_DRAW_MS, moveMs: MOVE_DRAW_MS, extMs: EXT_DRAW_MS });
            return v === true ? render().then(() => 0) : v;
        };
        ctx.loop('MAIN', 8, tick);
        const t0 = Date.now();
        render().then(() => log.info('first frame done (' + (Date.now() - t0) + ' ms)')).catch((e) => log.warn('first render: ' + e))
            .then(() => setTimeout(() => { try { makeExt(); } catch (e) { log.warn('exterior: ' + ((e && e.message) || e)); } }, 0));
    },
});

