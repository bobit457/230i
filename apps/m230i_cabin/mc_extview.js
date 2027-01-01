'use strict';
/**
 * mc_extview.js - the Exterior page, drawn from mc_exterior.js's view(): the beat grid with the lights this 230i takes,
 * and a G42 coupe from above with its own lamps lit as the beat has them. Pure drawing (no car), 1600 x 520.
 * Adapted from Ambient config's seqview.js (cauliflowermossgrape/idrive7-apps, MIT): its grid, drawn for 230i's rows.
 *
 *   drawExteriorPage(cv, t, v, x, G)   v: the view; x: the presses (pick, toggle, play, stop, clear, effect, beatLen,
 *                                       checkLights, setArmed, lookAgain)
 *   g42View(cv, t, x, y, w, h, lit, o)  the 230i from above, front up; lit: Set of light functions; o.tail 'us' | 'row'
 */
const { withAlpha } = require('./kit/canvas');

const AMBER = '#ffb020', RED = '#ff2a2a', WHITE = '#f4f6ff', DRL = '#dfe8ff';
const COLOR = { high: WHITE, cornL: WHITE, cornR: WHITE, fog: '#fff4c8', indL: AMBER, indR: AMBER, parkL: DRL, parkR: DRL,
    brake: RED, reverse: WHITE, rearFog: '#ff6060' };
const GRID = { x: 220, y: 146, w: 52, h: 288 };     // the beat grid: 16 cells of 52 across, the rows share 288 px

/** A point of the car, from its own 0..1 coordinates. */
const at = (box, u, v) => [box.l + u * box.w, box.t + v * box.h];

/**
 * The G42 from above: a long bonnet, the coupe's short roof and its wide rear haunches, the double kidney, L-shaped
 * tail lights. Its lamps: a turn signal in each mirror; in each headlight the daytime / parking ring along the top, the high beam inside, the
 * cornering light outside and the turn signal under it (the G42's is in the headlight); the fog lights low in the
 * bumper; at the back the L-shaped tail lights (brake), the reversing light inside them, the rear fog light low in the
 * bumper, and the rear turn signal: on a US car the red lamp itself, elsewhere an amber strip.
 */
function g42View(cv, t, x, y, w, h, lit, o) {
    o = o || {};
    const bh = h - 44, bw = Math.min(w * 0.44, bh * 0.45), box = { l: x + w / 2 - bw / 2, t: y + 30, w: bw, h: bh };
    const P = (pts) => pts.map((p) => at(box, p[0], p[1]));
    const has = (fn) => !o.rows || o.rows.indexOf(fn) >= 0;
    // body: narrow nose, the doors, the haunches wider than the front
    const body = [[0.2, 0], [0.8, 0], [0.93, 0.03], [0.96, 0.12], [0.95, 0.42], [0.99, 0.6], [1, 0.82], [0.96, 0.96], [0.84, 1],
        [0.16, 1], [0.04, 0.96], [0, 0.82], [0.01, 0.6], [0.05, 0.42], [0.04, 0.12], [0.07, 0.03]];
    cv.fill(P(body), withAlpha('#ffffff', 0.07));
    cv.polyline(P(body.concat([body[0]])), 2, withAlpha('#ffffff', 0.35));
    // bonnet lines, windscreen, roof, rear window, boot
    cv.line(...at(box, 0.3, 0.06), ...at(box, 0.36, 0.34), 1.5, withAlpha('#ffffff', 0.12));
    cv.line(...at(box, 0.7, 0.06), ...at(box, 0.64, 0.34), 1.5, withAlpha('#ffffff', 0.12));
    cv.fill(P([[0.14, 0.36], [0.86, 0.36], [0.8, 0.48], [0.2, 0.48]]), withAlpha('#9ab8ff', 0.14));
    cv.roundRect(...at(box, 0.2, 0.48), bw * 0.6, bh * 0.17, 10, withAlpha('#ffffff', 0.05));
    cv.fill(P([[0.2, 0.65], [0.8, 0.65], [0.87, 0.78], [0.13, 0.78]]), withAlpha('#9ab8ff', 0.11));
    // mirrors
    cv.fill(P([[0.04, 0.38], [-0.08, 0.4], [-0.08, 0.44], [0.04, 0.44]]), withAlpha('#ffffff', 0.16));
    cv.fill(P([[0.96, 0.38], [1.08, 0.4], [1.08, 0.44], [0.96, 0.44]]), withAlpha('#ffffff', 0.16));
    // the double kidney
    cv.roundRect(...at(box, 0.375, 0.008), bw * 0.11, bh * 0.028, 4, withAlpha('#ffffff', 0.22));
    cv.roundRect(...at(box, 0.515, 0.008), bw * 0.11, bh * 0.028, 4, withAlpha('#ffffff', 0.22));
    const lamp = (fn, pts, glow) => {
        if (!has(fn)) return;
        const on = lit.has(fn), c = COLOR[fn], q = P(pts);
        if (on && glow) {
            const xs = q.map((p) => p[0]), ys = q.map((p) => p[1]), cx = (Math.min(...xs) + Math.max(...xs)) / 2;
            const yy = glow < 0 ? Math.min(...ys) - 4 : Math.max(...ys) + 4;
            cv.fill([[cx, yy], [cx - 12, yy + glow * 20], [cx + 12, yy + glow * 20]], withAlpha(c, 0.12));
        }
        if (on) {
            const xs = q.map((p) => p[0]), ys = q.map((p) => p[1]);
            cv.roundRect(Math.min(...xs) - 6, Math.min(...ys) - 6, Math.max(...xs) - Math.min(...xs) + 12, Math.max(...ys) - Math.min(...ys) + 12, 8, withAlpha(c, 0.22));
        }
        cv.fill(q, on ? c : withAlpha('#ffffff', 0.14));
    };
    const mirror = (pts) => pts.map((p) => [1 - p[0], p[1]]);
    // front, left side (the right is its mirror image)
    const FRONT = {
        park: [[0.09, 0.028], [0.33, 0.016], [0.33, 0.03], [0.1, 0.042]],
        high: [[0.22, 0.036], [0.31, 0.032], [0.31, 0.058], [0.22, 0.062]],
        corn: [[0.08, 0.05], [0.2, 0.044], [0.2, 0.068], [0.09, 0.074]],
        ind: [[0.08, 0.08], [0.3, 0.066], [0.3, 0.074], [0.09, 0.088]],
        fog: [[0.1, -0.02], [0.22, -0.02], [0.22, -0.008], [0.1, -0.008]],
    };
    lamp('parkL', FRONT.park, -1); lamp('parkR', mirror(FRONT.park), -1);
    lamp('high', FRONT.high, -1); lamp('high', mirror(FRONT.high), -1);
    lamp('cornL', FRONT.corn, -1); lamp('cornR', mirror(FRONT.corn), -1);
    lamp('indL', FRONT.ind); lamp('indR', mirror(FRONT.ind));
    lamp('fog', FRONT.fog, -1); lamp('fog', mirror(FRONT.fog), -1);
    // rear: the L of each tail light, the reversing light inside it, the rear fog light low on the left
    const TAIL = [[0.03, 0.9], [0.08, 0.9], [0.1, 0.955], [0.34, 0.965], [0.34, 0.985], [0.08, 0.98], [0.03, 0.95]];
    lamp('brake', TAIL, 1); lamp('brake', mirror(TAIL), 1);
    // a side's parking light is its tail light too (dimmer than the brake light)
    if (has('parkL') && lit.has('parkL') && !lit.has('brake')) cv.fill(P(TAIL), withAlpha(RED, 0.6));
    if (has('parkR') && lit.has('parkR') && !lit.has('brake')) cv.fill(P(mirror(TAIL)), withAlpha(RED, 0.6));
    // the turn signal in each mirror
    const MIRROR = [[-0.07, 0.405], [0.02, 0.392], [0.02, 0.402], [-0.07, 0.415]];
    lamp('indL', MIRROR); lamp('indR', mirror(MIRROR));
    if (o.tail === 'row') {
        const ind = [[0.14, 0.958], [0.24, 0.962], [0.24, 0.972], [0.14, 0.97]];
        lamp('indL', ind); lamp('indR', mirror(ind));
    } else if (has('indL') || has('indR')) {
        // US: the turn signal is the red tail light itself
        const inner = [[0.12, 0.959], [0.32, 0.968], [0.32, 0.982], [0.12, 0.977]];
        if (lit.has('indL') && has('indL')) cv.fill(P(inner), RED);
        if (lit.has('indR') && has('indR')) cv.fill(P(mirror(inner)), RED);
    }
    const REV = [[0.26, 0.93], [0.34, 0.932], [0.34, 0.952], [0.26, 0.95]];
    lamp('reverse', REV, 1); lamp('reverse', mirror(REV), 1);
    lamp('rearFog', [[0.24, 1.004], [0.34, 1.004], [0.34, 1.016], [0.24, 1.016]], 1);
    cv.text('Front', x + 20, y + 14, 14, t.dim, { font: 'bold', spacing: 0.3 });
    cv.text('230i', x + w / 2, box.t + bh * 0.6, 16, withAlpha('#ffffff', 0.35), { align: 'center', font: 'bold' });
}

function drawExteriorPage(cv, t, v, x, G) {
    const p = v.preset, rows = v.rows, busy = v.playing || !!v.checking;
    const text = (s, xx, yy, size, c, o) => cv.text(s, xx, yy, size, c, o);
    const target = (xx, yy, w, h, run, key, r) => { if (cv.target && cv.own) cv.target(xx, yy, w, h, run, key, r || 5); };
    G.panel(cv, t, 24, 44, 1112, 468, 'Sequence: ' + p.name + ', ' + p.beatMs + ' ms a beat');
    // the six sequences
    v.presets.forEach((q, i) => {
        const xx = 44 + i * 178, on = i === v.slot;
        cv.roundRect(xx, 102, 168, 32, 8, on ? withAlpha(t.accent, 0.35) : withAlpha('#ffffff', 0.06));
        text((i + 1) + ' ' + q.name, xx + 84, 124, 16, on ? t.text : t.dim, { align: 'center', font: 'bold' });
        if (!busy) target(xx, 102, 168, 32, () => x.pick(i), 'seq-slot' + i, 8);
    });
    // the grid: this car's lights only
    const rh = Math.min(34, Math.floor(GRID.h / Math.max(1, rows.length))), gx = GRID.x, gy = GRID.y, cw = GRID.w;
    rows.forEach((l, r) => {
        const yy = gy + r * rh;
        text(l[1], gx - 12, yy + rh / 2 + 6, 15, v.checking && v.checking.name === l[0] ? t.warn : t.dim, { align: 'right' });
        for (let b = 0; b < 16; b++) {
            const xx = gx + b * cw, on = p.beats[b].indexOf(l[0]) >= 0;
            cv.roundRect(xx + 2, yy + 3, cw - 4, rh - 6, 5, on ? COLOR[l[0]] : withAlpha('#ffffff', b % 4 === 0 ? 0.09 : 0.05));
            if (!busy) target(xx, yy, cw, rh, () => x.toggle(b, l[0]), 'seq-cell' + l[0] + '-' + b);
        }
    });
    const gh = rows.length * rh;
    if (!v.checking && v.beat !== null && v.beat !== undefined) cv.strokeRoundRect(gx + v.beat * cw, gy - 4, cw, gh + 8, 6, 2, v.playing ? t.warn : withAlpha('#ffffff', 0.7));
    for (let b = 0; b < 16; b += 4) text(String(b + 1), gx + b * cw + cw / 2, gy + gh + 16, 14, t.dim, { align: 'center' });
    // the last row: what to do, Check my lights, Effect, Clear
    const hint = !v.learned ? 'Check my lights flashes each outside light once, parked.'
        : v.stalk && v.armed ? 'Stalk: flash the high beams ' + (v.pulls === 2 ? 'twice' : v.pulls + ' times') + ' quickly, parked. Hold 2 s to stop.'
            : 'Tap a cell to switch that light in that beat. Saved by itself.';
    text(hint, 44, 494, 16, !v.learned && v.armed ? t.warn : t.dim);
    if (v.armed && v.state === 'ready') {
        G.button(cv, t, 548, 464, 240, 42, v.checking ? 'Checking...' : v.learned ? 'Check again' : 'Check my lights', () => x.checkLights(),
            { confirm: true, key: 'ext-check', busy: busy || !!v.blocked });
    }
    G.button(cv, t, 800, 464, 164, 42, v.effectName ? v.effectName : 'Effect', () => x.effect(), { key: 'seq-effect', busy });
    G.button(cv, t, 976, 464, 140, 42, 'Clear', () => x.clear(), { confirm: true, key: 'ext-clear', busy });
    // the stalk start, beside the switch
    G.button(cv, t, 560, 54, 262, 42, v.stalk ? 'Stalk start: On' : 'Stalk start: Off', () => x.setStalk(!v.stalk),
        { key: 'ext-stalk', primary: v.stalk, busy: !v.armed });
    // the switch, top right of the grid's panel
    if (!v.armed) {
        G.button(cv, t, 836, 54, 280, 42, 'Let 230i flash the lights', () => x.setArmed(true), { primary: true, confirm: true, key: 'ext-arm' });
    } else if (v.state === 'cannot') {
        G.button(cv, t, 836, 54, 136, 42, 'Look again', () => x.lookAgain(), { key: 'ext-look' });
        G.button(cv, t, 980, 54, 136, 42, 'Switch off', () => x.setArmed(false), { key: 'ext-disarm', color: t.warn });
    } else {
        G.button(cv, t, 916, 54, 200, 42, 'Switch off', () => x.setArmed(false), { key: 'ext-disarm', color: t.warn });
    }
    // the car
    G.panel(cv, t, 1152, 44, 424, 468, v.checking ? 'Checking your lights' : v.playing ? 'Playing on the car' : 'Your 230i');
    g42View(cv, t, 1160, 96, 408, 298, v.lit, { tail: v.tail, rows: rows.map((l) => l[0]) });
    text('Only for use on private property.', 1172, 404, 16, t.warn, { font: 'bold' });
    G.button(cv, t, 1172, 414, 186, 50, v.playing ? 'Stop' : 'Play', v.playing ? () => x.stop() : () => x.play(),
        { primary: true, color: v.playing ? t.crit : null, confirm: !v.playing, busy: v.checking ? true : !v.playing && !!v.blocked, key: 'seq-play' });
    G.button(cv, t, 1370, 414, 186, 50, p.beatMs + ' ms', () => x.beatLen(), { key: 'seq-beat', busy });
    const line = v.checking ? v.note : !v.playing && v.blocked ? v.blocked : v.note || 'Parked only, 30 s at most a press.';
    text(line, 1172, 494, 15, !v.playing && !v.checking && v.blocked ? t.crit : v.noteType === 'warn' ? t.warn : t.dim);
}

module.exports = { drawExteriorPage, g42View, COLOR };
