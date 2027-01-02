'use strict';
// Pictures of 230i's pages as iDrive 8 shows them (2880 x 960, the app in 0,76 2880 x 764): the app's own code with the
// kit's widgets, canvas and fonts, recorded as on the car and played back in software (the GPU draws the same ops).
// The car and the light engine are the test harness's stand-ins. The kit's header and bar are not drawn (the software
// path leaves them out; the pages here ask for none).
//   node tests/preview_id8.js <out dir> [page ...]      pages: home lights-off lights modes drive car trips exhaust exhaust-armed exterior
//                                                        settings settings-values settings-2 settings-health settings-trips settings-qrshort settings-cluster
const fs = require('fs');
const path = require('path');
const H = require('./harness');
const KIT = path.join(__dirname, '..', 'kit', 'runtime');
const { Recorder, play } = require(path.join(KIT, 'record'));
const { Canvas, ScaledCanvas } = require(path.join(KIT, 'canvas'));

const out = process.argv[2] || 'preview-id8';
const only = process.argv.slice(3);
const PLACE = { x: 0, y: 76, w: 2880, h: 764, full: true, scale: 1.419, ox: 305, oy: 26 };
const DX = PLACE.ox / PLACE.scale, DY = PLACE.oy / PLACE.scale;

// page coordinates -> the screen's pixels: the offset here, the scale in ScaledCanvas
class Off {
    constructor(sc) { this.sc = sc; }
    P(pts) { return pts.map((p) => [p[0] + DX, p[1] + DY]); }
    clear(c) { this.sc.clear(c); return this; }
    fillRect(x, y, w, h, c) { this.sc.fillRect(x + DX, y + DY, w, h, c); }
    gradientRect(x, y, w, h, st) { this.sc.gradientRect(x + DX, y + DY, w, h, st); }
    card(x, y, w, h, r, st) { this.sc.card(x + DX, y + DY, w, h, r, st); }
    roundRect(x, y, w, h, r, c) { this.sc.roundRect(x + DX, y + DY, w, h, r, c); }
    strokeRoundRect(x, y, w, h, r, lw, c) { this.sc.strokeRoundRect(x + DX, y + DY, w, h, r, lw, c); }
    rampRect(x, y, w, h, r, st, sx, sw) { this.sc.rampRect(x + DX, y + DY, w, h, r, st, sx === undefined || sx === null || isNaN(sx) ? undefined : sx + DX, sw === null || isNaN(sw) ? undefined : sw); }
    arc(cx, cy, r0, r1, a0, a1, c, o) { this.sc.arc(cx + DX, cy + DY, r0, r1, a0, a1, c, o); }
    line(xa, ya, xb, yb, lw, c) { this.sc.line(xa + DX, ya + DY, xb + DX, yb + DY, lw, c); }
    quad(pts, c) { this.sc.quad(this.P(pts), c); }
    triangle(pts, c) { this.sc.triangle(this.P(pts), c); }
    fillPolys(polys, c) { this.sc.fillPolys(polys.map((q) => this.P(q)), c); }
    _blit(f, gx, gy, gw, gh, x, y, s, c) { this.sc._blit(f, gx, gy, gw, gh, x + DX, y + DY, s, c); }
    // a layer: blended as the renderer blends its texture (ScaledCanvas.blit copies it opaque)
    blit(src, x, y) {
        const d = src.d, pre = new Uint8Array(d.length);
        for (let i = 0; i < d.length; i += 4) { const a = d[i + 3] / 255; pre[i] = d[i] * a; pre[i + 1] = d[i + 1] * a; pre[i + 2] = d[i + 2] * a; pre[i + 3] = d[i + 3]; }
        this.sc.drawPicture(pre, src.w, src.h, x + DX, y + DY, src.w, src.h, 1, null);
    }
    drawImage(d, w, h, x, y, W, Hh) { this.sc.drawImage(d, w, h, x + DX, y + DY, W, Hh); }
    drawPicture(d, w, h, x, y, W, Hh, a, clip) { this.sc.drawPicture(d, w, h, x + DX, y + DY, W, Hh, a, clip && [clip[0] + DX, clip[1] + DY, clip[2], clip[3]]); }
}
function picture(rec) {
    const sc = new ScaledCanvas(PLACE.w / PLACE.scale, PLACE.h / PLACE.scale, PLACE.scale);
    play(rec.words(), new Off(sc));
    const full = new Canvas(2880, 960).clear('#000000');
    full.blit(sc.canvas, 0, PLACE.y);
    return full;
}

const look = { kind: 'solid', upper: { rgb: [30, 170, 255], bright: 80 }, lower: { rgb: [30, 170, 255], bright: 80 }, speed: 2 };
const lightsOn = { settings: { lightsOwner: true, on: true, look }, lightState: 'ours' };
const drives = [{ at: Date.now() - 600000, live: true, s: { km: 21.7, moving: 1490, vAvg: 56, vMax: 118, gFwd: 0.46, gBrake: 0.78, gSide: 0.81, warm: 380 } },
    { at: Date.now() - 90000000, s: { km: 8.4, moving: 820, vAvg: 41, vMax: 96 } }, { at: Date.now() - 180000000, s: { km: 33.9, moving: 2210, vAvg: 61, vMax: 127 } }];
const SHOTS = [
    ['home', {}, 0],
    ['lights-off', {}, 1],
    ['lights', lightsOn, 1],
    ['modes', Object.assign({}, lightsOn, { settings: Object.assign({}, lightsOn.settings, { mode_sport: { kind: 'solid', upper: { rgb: [255, 0, 24], bright: 85 }, lower: { rgb: [255, 0, 24], bright: 85 }, speed: 2 }, mode_eco: 'original' }) }), 2],
    ['drive', { car: { rpm: 5756, speed: 137, oil: 24, coolant: 28, gLong: 0.29, gLat: 0, gear: 4, stage: 'D' } }, 3],
    ['car', {}, 4],
    ['trips', { drives }, 5],
    ['exhaust', {}, 6],
    ['exhaust-armed', { flapArmed: true }, 6],
    ['exterior', {}, 7],
    // (1.1.14) Settings and the pages its rows open
    ['settings', {}, 1, ['rail-settings']],
    ['settings-values', {}, 1, ['rail-settings', 'set-units']],
    ['settings-2', {}, 1, ['rail-settings', 'set-next']],
    ['settings-health', {}, 1, ['rail-settings', 'set-next', 'page-health']],
    ['settings-trips', { drives }, 1, ['rail-settings', 'set-next', 'page-trip-summary']],
    ['settings-qrshort', {}, 1, ['rail-settings', 'set-next', 'page-qr-log-short']],
    ['settings-cluster', {}, 1, ['rail-settings', 'set-next', 'page-cluster-performance']],
];
(async () => {
    fs.mkdirSync(out, { recursive: true });
    for (const [name, o, tab, go] of SHOTS) {
        if (only.length && only.indexOf(name) < 0) continue;
        let shot = null;
        const real = {
            canvas: () => { const r = new Recorder(1600, 520); r.own = true; r.place = PLACE; r.chrome = { tabs: null }; return r; },
            image: (rec) => { shot = rec; },
        };
        const h = H.load(Object.assign({ real }, o));
        await h.started; await h.settle(5);
        await h.tab(tab);
        if (tab === 4) {
            h.handlers['de.bmw.infotainment.vehicle.TPMS'].statusTyrePressure({ actualValuePressureTyreFLH: 236, actualValuePressureTyreFRH: 238, actualValuePressureTyreRLH: 212, actualValuePressureTyreRRH: 240 });
            h.handlers['de.bmw.infotainment.vehicle.TPMS'].statusTargetTyrePressure({ targetPressureTyreFLH: 240, targetPressureTyreFRH: 240, targetPressureTyreRLH: 240, targetPressureTyreRRH: 240 });
            await h.settle(520);
        }
        if (name === 'settings-trips' && h.bg && h.bg.trips) {
            // two drives, played through a trip log of its own with its clock moved on (the log keeps what it is told)
            let t = Date.now() - 3 * 3600000;
            const T = require(path.join(__dirname, '..', 'apps', 'm230i_cabin', 'mc_trips')).trips({ now: () => t, drive: () => ({ at: t - 60000, s: { km: 24.6, vMax: 112 } }) });
            [[['comfort', 9], ['sport', 14, true], ['comfort', 4]], [['eco', 18], ['comfort', 7]]].forEach((drive) => {
                T.state(8);
                drive.forEach(([m, min, open]) => {
                    T.mode(m);
                    if (open) T.flap({ armed: true, flap: 'OPEN' });
                    t += min * 60000;
                    if (open) T.flap({ armed: true, flap: 'CLOSED' });
                });
                T.state(12); t += 40 * 60000;
            });
            h.bg.trips = T;
        }
        if (name === 'settings-qrshort' || name === 'settings-health') {
            // a log with some warnings and errors, as the kit writes it, so the code is a full one
            const T0 = Date.now() - 1500000, L = [], at = (sec, lvl, msg) => L.push(new Date(T0 + sec * 1000).toISOString() + ' ' + lvl + ' ' + msg);
            at(0, 'INFO', 'starting m230i_cabin ' + (h.ctx.spec && h.ctx.spec.version) + ' (node up 2630 ms)');
            for (let i = 0; i < 40; i++) {
                at(10 + i * 30, 'INFO', 'mode OPEN -> accepted=true confirmed=UNKNOWN (DME accepted)');
                if (i % 3 === 0) at(12 + i * 30, 'WARN', 'exhaust: read-back ' + i + ' gave no answer in 1500 ms (the DME was busy), tried again');
                if (i % 7 === 0) at(14 + i * 30, 'ERROR', 'lights: write bus 1 NAD ' + (i % 4) + ' -> 7f 2e 22 (conditions not correct), ' + (200 + i) + ' ms');
            }
            fs.writeFileSync(path.join(h.ctx.dataDir, ((h.ctx.spec && h.ctx.spec.id) || 'm230i_cabin') + '.log'), L.join('\n') + '\n');
        }
        for (const k of go || []) { await h.frame(); await h.press(k); await h.settle(2); }
        await h.frame();
        const t0 = Date.now(), pic = picture(shot);
        fs.writeFileSync(path.join(out, name + '.png'), pic.png(6));
        console.log(name, (Date.now() - t0) + ' ms');
    }
    process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
