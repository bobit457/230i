'use strict';
/**
 * mc_model.js - 230i's screen model: where everything is on the 1600 x 520 page, what a touch there means, and the
 * values the pages show worked out from the car's. Pure (no drawing, no car), Node 8, so it is checked on its own
 * (tests/test_model.js).
 */
const W = 1600, H = 520;
// (1.1.14) Settings and a page it opens (Health, Trip summary, QR log: short): 230i's own on iDrive 8 (mc_settings.js)
const TABS = ['Home', 'Light', 'Modes', 'Drive', 'Car', 'Trips', 'Exhaust', 'Exterior', 'Settings', 'Settings page'];
const P = { home: 0, light: 1, modes: 2, drive: 3, car: 4, trips: 5, exhaust: 6, exterior: 7, settings: 8, sheet: 9 };
// the header's tabs (1.1.9): the pages but Exterior, which is the second part of Lights (Interior | Exterior on both)
const TAB_BAR = ['Home', 'Lights', 'Modes', 'Drive', 'Car', 'Trips', 'Exhaust'];
/** The tab lit for a page: Lights for both its parts. */
const tabOf = (page) => (page === P.exterior ? P.light : page === P.settings || page === P.sheet ? TAB_BAR.length : page);

// the colours offered as swatches: BMW M's three, then the usual cabin colours (LED-friendly: fully saturated)
const SWATCHES = [
    ['M Light Blue', [30, 170, 255]], ['M Blue', [0, 70, 255]], ['M Red', [255, 0, 24]], ['White', [255, 255, 255]],
    ['Amber', [255, 150, 0]], ['Violet', [120, 60, 255]], ['Green', [0, 255, 60]], ['Pink', [255, 40, 170]],
];
// M split: M light blue on the upper lights (dash and door lines), M red on the lower ones (footwells, pockets)
const M_SPLIT = { upper: [30, 170, 255], lower: [255, 0, 24] };
const EFFECTS = [['solid', 'Solid'], ['breathing', 'Breathe'], ['rainbow', 'Rainbow'], ['fade', 'Fade'], ['wave', 'Wave']];
const SPEEDS = [[1, 'Slow'], [2, 'Normal'], [3, 'Fast']];
const PARTS = [['all', 'All lights'], ['upper', 'Upper'], ['lower', 'Lower']];
const MODE_NAMES = { sport: 'Sport', comfort: 'Comfort', eco: 'Eco Pro', adaptive: 'Adaptive', hybrid: 'Hybrid', electric: 'Electric',
    sportPlus: 'Sport Plus', sportInd: 'Sport Individual', m1: 'M1', m2: 'M2' };

// Light page
const RING = { cx: 300, cy: 290, R: 184, r: 132 };
const SLIDER = { x: 652, y: 246, w: 860, h: 36 };
const SWATCH = { x: 652, y: 306, d: 76, gap: 32 };
const DRAG_MS = 120;                 // a finger on the ring or the slider: the lights follow at most this often

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

/**
 * What the screen shows of the page's coordinates, from where the kit put the frame (the recorder's place: device
 * px = page px x scale + ox): { x0, x1 } (page px, x0 <= 0, x1 >= W). iDrive 8's screen is wider than the page the kit
 * scales up to fill its height, so there is room both sides (about 215 page px each on the car). No place (the software
 * path, another layout): the page. At most SIDE_MAX a side. top: where a page's own drawing can start (on iDrive 8 the
 * area's top edge, about -18: the header row is the page's when it asks for no header, main.js Home; else PAGE_TOP);
 * free: that header row is the page's (then Home draws its own Settings button).
 */
const SIDE_MAX = 480, TOP_MAX = 60, PAGE_TOP = 34;      // PAGE_TOP: under the tab row (or the header) when it stays
function shownRect(place) {
    const p = place;
    if (!p || !p.full || !(p.scale > 0) || !(p.w > 0) || typeof p.ox !== 'number') return { x0: 0, x1: W, top: PAGE_TOP, free: false };
    // the header row is the page's to draw in only on iDrive 8 (its area is 2880 wide; the kit leaves a bare page's header
    // out only there, display.js _tabList); elsewhere the header stays over y < 38
    const free = p.w >= 2400 && typeof p.oy === 'number';
    return { x0: Math.round(clamp(-p.ox / p.scale, -SIDE_MAX, 0)), x1: Math.round(clamp((p.w - p.ox) / p.scale, W, W + SIDE_MAX)),
        top: free ? Math.round(clamp(-p.oy / p.scale, -TOP_MAX, 0)) : PAGE_TOP, free };
}
const isNum = (x) => typeof x === 'number' && isFinite(x);

/** A touch on the colour ring (a finger's width either side counts). */
function ringAt(x, y) {
    const dx = x - RING.cx, dy = y - RING.cy, d = Math.sqrt(dx * dx + dy * dy);
    return d >= RING.r - 14 && d <= RING.R + 14;
}
/** The hue under a touch on the ring: 0 at the top, clockwise. */
function hueAt(x, y) { return (Math.atan2(x - RING.cx, -(y - RING.cy)) * 180 / Math.PI + 360) % 360; }
/** Where a hue sits on the ring's middle: [x, y]. */
function ringPoint(h) {
    const a = h * Math.PI / 180, m = (RING.R + RING.r) / 2;
    return [RING.cx + Math.sin(a) * m, RING.cy - Math.cos(a) * m];
}
/** A touch on the brightness slider (its height plus 16 px either side). */
function sliderAt(x, y) { return x >= SLIDER.x - 20 && x <= SLIDER.x + SLIDER.w + 20 && y >= SLIDER.y - 16 && y <= SLIDER.y + SLIDER.h + 16; }
/** The brightness under a touch on the slider: 5 to 100 %, whole numbers (5 %: never dark by accident). */
function brightAt(x) { return Math.round(clamp(5 + ((x - SLIDER.x) / SLIDER.w) * 95, 5, 100)); }
/** Where a brightness sits on the slider (x). */
function sliderX(b) { return SLIDER.x + clamp((b - 5) / 95, 0, 1) * SLIDER.w; }
/** The swatches' boxes: [{ name, rgb, x, y, w, h }]. */
function swatchRects() {
    return SWATCHES.map((s, i) => ({ name: s[0], rgb: s[1], x: SWATCH.x + i * (SWATCH.d + SWATCH.gap), y: SWATCH.y, w: SWATCH.d, h: SWATCH.d }));
}

const hex = (rgb) => '#' + rgb.map((v) => ('0' + clamp(Math.round(v), 0, 255).toString(16)).slice(-2)).join('');
/** A colour at a brightness (0-100), as the preview shows it: never quite black, so a dim colour still reads. */
function shade(rgb, bright) {
    const f = 0.18 + 0.82 * clamp(isNum(bright) ? bright : 100, 0, 100) / 100;
    return rgb.map((v) => Math.round(v * f));
}
/** The swatch a colour is (within a few steps of one), or null. */
function swatchOf(rgb) {
    if (!Array.isArray(rgb)) return null;
    const s = SWATCHES.find((w) => w[1].every((v, i) => Math.abs(v - rgb[i]) <= 3));
    return s ? s[0] : null;
}
/** A look with every light one colour (the Modes page's swatches). */
function solidLook(rgb, bright, speed) {
    const b = clamp(isNum(bright) ? Math.round(bright) : 80, 5, 100);
    return { kind: 'solid', upper: { rgb: rgb.slice(), bright: b }, lower: { rgb: rgb.slice(), bright: b }, speed: speed || 2 };
}
/** The part of a look a page edits ('lower': the lower lights, else the upper ones). */
const partOf = (look, part) => (part === 'lower' ? look.lower : look.upper);

/**
 * A new look from the old with a colour and / or a brightness put on a part ('all', 'upper', 'lower'). All: both get
 * the colour and the brightness; a part: only its own. Returns { upper, lower } (copies).
 */
function withPart(look, part, rgb, bright) {
    const cp = (c) => ({ rgb: c.rgb.slice(), bright: c.bright });
    const up = cp(look.upper), lo = cp(look.lower);
    const put = (c) => { if (rgb) c.rgb = rgb.slice(); if (isNum(bright)) c.bright = clamp(Math.round(bright), 5, 100); if (!isNum(c.bright)) c.bright = 80; };
    if (part !== 'lower') put(up);
    if (part !== 'upper') put(lo);
    return { upper: up, lower: lo };
}

/**
 * The rev guide for a cold engine (Warm-Up's limitFor, cauliflowermossgrape/idrive7-apps, MIT): the cold limit up to
 * the redline, climbing with the oil from 30 °C to warm. null without an oil temperature.
 */
function revGuide(oil, warm, cold, red) {
    if (!isNum(oil) || !isNum(warm) || !isNum(red)) return null;
    cold = Math.min(isNum(cold) ? cold : red, red);
    if (oil >= warm) return red;
    return Math.round((cold + (red - cold) * clamp((oil - 30) / (warm - 30), 0, 1)) / 100) * 100;
}

/**
 * The engine's warm-up as the Drive page says it: { state, text, tone } with state 'none' (no reading), 'cold',
 * 'warming', 'warm' or 'hot'. Hot: oil from 135 °C or coolant from 118 °C (the B48's oil runs up to about 130 °C in
 * hard use; this is 230i's own caution line, not a BMW limit: the car's own warnings come first).
 */
const HOT_OIL = 135, HOT_COOLANT = 118, COLD_OIL = 40;
function warmState(oil, coolant, warm) {
    if (!isNum(oil) && !isNum(coolant)) return { state: 'none', text: 'No engine temperatures yet', tone: 'dim' };
    if ((isNum(oil) && oil >= HOT_OIL) || (isNum(coolant) && coolant >= HOT_COOLANT)) return { state: 'hot', text: 'Running hot: take it easy', tone: 'crit' };
    if (!isNum(oil)) return { state: 'none', text: 'No oil temperature yet', tone: 'dim' };
    if (oil < COLD_OIL) return { state: 'cold', text: 'Cold engine: go gently', tone: 'cold' };
    if (oil < warm) return { state: 'warming', text: 'Warming up', tone: 'warn' };
    return { state: 'warm', text: 'Warm: full power is fine', tone: 'ok' };
}

/**
 * A tyre's pressure against the car's own target: { pct, state: 'ok' | 'low' | 'high' | 'none' }. Only the ratio is
 * used (as Warm-Up does), so no unit is needed. Low under 90 %, high over 115 %.
 */
function tyreState(p, target) {
    if (!isNum(p) || !isNum(target) || target <= 0 || p <= 0) return { pct: null, state: 'none' };
    const pct = Math.round(p / target * 100);
    return { pct, state: pct < 90 ? 'low' : pct > 115 ? 'high' : 'ok' };
}

/** Is a value older than ms (the Car page greys out what the car has stopped sending)? */
const stale = (at, now, ms) => !isNum(at) || now - at > (ms || 30000);

/** A whole number with thousands commas (4500 -> "4,500"). */
function commas(n) {
    if (!isNum(n)) return '--';
    const s = String(Math.round(Math.abs(n))), out = [];
    for (let i = s.length; i > 0; i -= 3) out.unshift(s.slice(Math.max(0, i - 3), i));
    return (n < 0 ? '-' : '') + out.join(',');
}


// ---- when the page is drawn (main.js tick), 230i 1.1.11 ----
// Bo's 1.1.10 log: 230i used about 19% of a core while driving with its screen on, 2 to 8% parked. The Drive page's
// dials change every frame while the car moves, so every frame went to the renderer. Now:
//   - the Drive page while the car moves: DRIVE_MOVING_MS between frames (30 a second; setting driveFps "60": every one)
//   - a page with nothing new: looked at again in IDLE_LOOK_MS, not 60 times a second (a touch or a change still draws
//     at once: a touch draws itself, a change within IDLE_LOOK_MS)
const DRIVE_MOVING_MS = 33, MOVING_KMH = 3, IDLE_LOOK_MS = 50;
/**
 * The loop's verdict for one look: true (draw now) or the ms until the next look (nothing to draw). st: { page, now,
 * drawnAt, pokedAt, dirty, speed (km/h | null), fps ('30' | '60'), moves (the Light page's effect moves), wide (Home's
 * frame changed), carMs, moveMs, extMs, pokedMs }
 */
function nextDraw(st) {
    const since = st.now - st.drawnAt;
    if (st.now - st.pokedAt < st.pokedMs) return true;
    if (st.page === P.drive) {
        const moving = isNum(st.speed) && st.speed > MOVING_KMH;
        if (!moving || st.fps === '60' || since >= DRIVE_MOVING_MS) return true;
        return DRIVE_MOVING_MS - since;
    }
    if (st.dirty || (st.page === P.home && st.wide)) return true;
    const due = (ms) => (since >= ms ? true : Math.min(IDLE_LOOK_MS, ms - since));
    if (st.page === P.car || st.page === P.trips || st.page === P.sheet) return due(st.carMs);   // (P.sheet: Health samples every 2 s)
    if (st.page === P.light && st.moves) return due(st.moveMs);
    if (st.page === P.exterior) return due(st.extMs);
    return IDLE_LOOK_MS;
}

module.exports = {
    nextDraw, DRIVE_MOVING_MS, MOVING_KMH, IDLE_LOOK_MS,
    shownRect, SIDE_MAX, TAB_BAR, tabOf,
    W, H, TABS, P, SWATCHES, M_SPLIT, EFFECTS, SPEEDS, PARTS, MODE_NAMES, RING, SLIDER, SWATCH, DRAG_MS,
    ringAt, hueAt, ringPoint, sliderAt, brightAt, sliderX, swatchRects, hex, shade, swatchOf, solidLook, partOf, withPart,
    revGuide, warmState, tyreState, stale, commas, HOT_OIL, HOT_COOLANT, COLD_OIL, clamp, isNum,
};
