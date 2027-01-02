'use strict';
/**
 * mc_shortlog.js - the log cut down to its errors and key events, for Settings > QR log: short (main.js) and the
 * health screen's last errors (mc_health.js). Pure: text in, text out (Node 8), checked in tests/test_health.js.
 *
 * It works on the kit's short log text (kit/qrlog.js logText: "-- <day> (UTC)" lines, then "hh:mm:ss [LEVEL ]message",
 * no level for INFO), and gives text of the same kind, so the kit's own QR pages carry it unchanged: the same
 * MGULOG2 codes, raw deflate with the same dictionary, read by the same decoder as the full QR log.
 *
 *   short(text, opts)   errors, warnings and key events; a line that comes again kept once, at its last time, with
 *                       "(x<n>)" after it; the processor line only the last CPU_LINES times; at most opts.max lines
 *   entries(text)       the log's lines as { day, time, level, msg } (level INFO for the kit's lines with none)
 *   problems(text)      the warnings and errors only, newest last, each with a plain-words text (plain below)
 *   plain(msg)          { text, harmless }: what a warning or error means, in plain words (the message itself, cut
 *                       short, when it is not one 230i knows)
 */

const MAX = 90;               // lines at most: about 2 QR pages of the Medium size
const CPU_LINES = 3;          // the processor and memory line (mc_stats.js, once a minute): the last few only

// the kit's levels worth showing in a short log (INFO and DEBUG are looked at line by line, KEY below)
const LOUD = ['WARN', 'ERROR', 'FATAL', 'SDK_ERROR'];
// info lines that say what happened: the start and stop, the memory, and what 230i did to the car
const KEY = [
    /^starting /, /^shutdown/, /^registered active/, /^first frame done/, /^first render/, /^safe boot/,
    /memory level/, /^apps' memory/, /^this unit has no /,
    /^exhaust/, /^open after start/, /^mode [A-Z]+ -> /, /^flap/, /^DME ident/,
    /^exterior/, /^strobe:/, /^lever/,
    /^lights: (?!write |bus \d reply|\(more\))/,
    /^cluster album/, /^photo album/,
    /^cpu /, /^page: /, /^trip: /,
];
// BMW's software saying the same harmless things at every start (mc_sdkguard.js quiets the worst of them)
// (seen in every log from the car so far: services BMW's SDK looks for and home-made apps don't get)
const SDK_NOISE = /buildTypedProxy|Failed to create \w+ proxy|fileAccess::readJsonFile|UserManagerImpl::init|AnalyticsServiceImpl::init|CurrentVehicleUnits::initVehicleDataProxy|sendCachedUpdates|Attribute::unsubscribe/;
const HARMLESS = [/analytics internal timeout|Works as designed/i, /Failed to build proxy|VehicleDataImpl::init|pwfStatus/, /INVALID_MODELID/, SDK_NOISE];
const LINE_CUT = 160;         // a line in the short log at most (the full one keeps 300)

const LINE = /^(\d\d:\d\d:\d\d) (?:(WARN|ERROR|FATAL|SDK_ERROR|SDK_WARN|SDK_INFO|DEBUG) )?(.*)$/;

function entries(text) {
    let day = null;
    const out = [];
    String(text || '').split('\n').forEach((l) => {
        const d = /^-- (\d{4}-\d\d-\d\d)/.exec(l);
        if (d) { day = d[1]; return; }
        const m = LINE.exec(l);
        if (m) out.push({ day, time: m[1], level: m[2] || 'INFO', msg: m[3] });
    });
    return out;
}

const keep = (e) => (LOUD.indexOf(e.level) >= 0 ? !HARMLESS.some((re) => re.test(e.msg)) : e.level === 'INFO' && KEY.some((re) => re.test(e.msg)));

function short(text, opts) {
    const max = (opts && opts.max) || MAX;
    const list = entries(text).filter(keep);
    // each message once, at its last time, with how often it came
    const count = {}, lastAt = {};
    list.forEach((e, i) => { const k = e.level + ' ' + e.msg; count[k] = (count[k] || 0) + 1; lastAt[k] = i; });
    const cpu = list.map((e, i) => (/^cpu /.test(e.msg) ? i : -1)).filter((i) => i >= 0).slice(-CPU_LINES);
    const picked = list.filter((e, i) => (/^cpu /.test(e.msg) ? cpu.indexOf(i) >= 0 : lastAt[e.level + ' ' + e.msg] === i)).slice(-max);
    const out = [];
    let day = null;
    picked.forEach((e) => {
        if (e.day && e.day !== day) { day = e.day; out.push('-- ' + day + ' (UTC)'); }
        const n = /^cpu /.test(e.msg) ? 1 : count[e.level + ' ' + e.msg];
        const msg = e.msg.length > LINE_CUT ? e.msg.slice(0, LINE_CUT - 3) + '...' : e.msg;
        out.push(e.time + ' ' + (e.level === 'INFO' ? '' : e.level + ' ') + msg + (n > 1 ? ' (x' + n + ')' : ''));
    });
    return out.length ? out.join('\n') : '(no errors or key events in the log)';
}

// what a warning or an error means, for the health screen: [pattern, plain words (or a function of the match), harmless]
const PLAIN = [
    [/analytics internal timeout|Works as designed/i, 'BMW\u0027s usage reporting timed out', true],
    [/Failed to build proxy|VehicleDataImpl::init|pwfStatus/, 'BMW\u0027s vehicle data is not given to home-made apps', true],
    [/INVALID_MODELID|sendCachedUpdates/, 'BMW\u0027s screen software refused an update it does not need', true],
    [SDK_NOISE, 'BMW\u0027s software looked for a service home-made apps do not get', true],
    [/waitUntilAvailable\(\d+\) timed out/, 'The car\u0027s screen software took over a minute to answer at the start', false],
    [/display language unavailable/i, 'The car did not say its screen language, so 230i uses English', false],
    [/this unit has no ([\w.]+)/, (m) => 'This head unit has no ' + m[1].split('.').pop() + ' signal: 230i runs without it', false],
    [/cluster album: Park capability/, 'Photo album: the car does not give the Park signal it looks for', false],
    [/cluster album: verified raw zero speed and Park/, 'Photo album: Park and standing still checked another way', false],
    [/cluster album|photo album/i, (m, msg) => 'Photo album: ' + msg.replace(/^(cluster|photo) album:\s*/i, ''), false],
    [/NRC 22|conditionsNotCorrect|conditions not correct/i, 'The engine unit would not take the flap command just then', false],
    [/MEMORY_LIMIT|MEMORY_OUT|MEMORY_LOW/, 'The head unit ran low on memory for its apps', false],
    [/CPU_LIMIT/, 'The head unit said 230i used too much processor', false],
    [/^first render/, 'The first picture did not draw', false],
    [/^tyres:/, 'The tyre pressures could not be read', false],
    [/^wallpaper:|^tiles:/, 'A Home picture could not be loaded', false],
];
const CUT = 90;
function plain(msg) {
    const s = String(msg || '');
    for (const p of PLAIN) {
        const m = p[0].exec(s);
        if (m) { const text = typeof p[1] === 'function' ? p[1](m, s) : p[1]; return { text: text.length > CUT ? text.slice(0, CUT - 3) + '...' : text, harmless: p[2] }; }
    }
    const t = s.replace(/^(Error|RemoteError|TypeError):\s*/, '').replace(/\s+/g, ' ');
    return { text: t.length > CUT ? t.slice(0, CUT - 3) + '...' : t, harmless: false };
}

/**
 * The warnings and errors, newest last: [{ day, time, level, msg, text, harmless, n }]. The same plain words again
 * (one message, or BMW's few that say the same thing): once, at its last time, n times.
 */
function problems(text) {
    const list = entries(text).filter((e) => LOUD.indexOf(e.level) >= 0);
    const by = {}, order = [];
    list.forEach((e) => {
        const k = plain(e.msg).text;
        if (!by[k]) { by[k] = Object.assign({ n: 0 }, e, plain(e.msg)); order.push(k); }
        by[k].n++; by[k].day = e.day; by[k].time = e.time; by[k].level = e.level; by[k].msg = e.msg;
        order.splice(order.indexOf(k), 1); order.push(k);
    });
    return order.map((k) => by[k]);
}

module.exports = { short, entries, problems, plain, MAX, CPU_LINES };
