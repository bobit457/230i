'use strict';
/**
 * mc_stats.js - one short line in the log about once a minute: how busy the head unit's processor is and how much
 * memory is left, and this app's own share. Read-only (files under /proc and Node's own counters), cheap, never throws.
 *
 *   cpu 23% (4 cores, load 1.42) app 3.1% rss 61MB, mem free 812 of 3900MB, apps 9 612MB
 *
 *   cpu    the whole head unit's processor, busy time since the line before (all cores together: 100% = every core busy)
 *   load   the 1-minute load average            app  this app's own processor time since the line before, of one core
 *   rss    this app's memory                    mem free  memory the system can still give (MemAvailable) of its total
 *   apps   the apps the platform counts (kit/appmem.js) and their memory together: it stops apps at 1000 MB
 *
 * The QR log (kit/qrlog.js) keeps it: it leaves out only lines starting "loop MAIN" or "display: <digit>".
 *
 *   const stop = stats(log, { everyMs, proc, setInterval, cpuUsage, memoryUsage, now })
 *   line(state, opts) -> the line (and state updated for the next one)
 */
const fs = require('fs');
const path = require('path');
const appmem = require('./kit/appmem');

const EVERY_MS = 60000;
const FIRST_MS = 15000;             // the first line soon after the start, then once a minute
const MB = (kb) => Math.round(kb / 1024);
const read = (root, f) => { try { return fs.readFileSync(path.join(root, f), 'utf8'); } catch (e) { return ''; } };
const kbField = (s, k) => { const m = new RegExp('^' + k + ':\\s*(\\d+)', 'm').exec(s); return m ? Number(m[1]) : null; };
const pct = (n) => (n < 10 ? n.toFixed(1) : String(Math.round(n))) + '%';

/** The processor's first line in /proc/stat: { busy, total } in ticks, or null. */
function cpuTicks(stat) {
    const m = /^cpu\s+([\d\s]+)$/m.exec(stat || '');
    if (!m) return null;
    const v = m[1].trim().split(/\s+/).map(Number);
    if (v.length < 4 || v.some((x) => !isFinite(x))) return null;
    const total = v.slice(0, 8).reduce((a, b) => a + b, 0), idle = v[3] + (v[4] || 0);    // idle + iowait
    return { busy: total - idle, total };
}
const cores = (stat) => ((stat || '').match(/^cpu\d+\s/mg) || []).length;

/** One line. state keeps the counters of the line before ({}: the first, whose busy shares are since the start). */
function line(state, opts) {
    const o = opts || {}, root = o.proc || '/proc', now = (o.now || Date.now)();
    const cpuUsage = o.cpuUsage || process.cpuUsage, memoryUsage = o.memoryUsage || process.memoryUsage;
    const parts = [];
    const stat = read(root, 'stat'), t = cpuTicks(stat), n = cores(stat);
    const load = /^([\d.]+)/.exec(read(root, 'loadavg'));
    let cpu = 'cpu ?';
    if (t && state.ticks && t.total > state.ticks.total) cpu = 'cpu ' + pct(100 * (t.busy - state.ticks.busy) / (t.total - state.ticks.total));
    else if (t && t.total > 0) cpu = 'cpu ' + pct(100 * t.busy / t.total);
    const extra = [n ? n + ' cores' : null, load ? 'load ' + load[1] : null].filter(Boolean);
    parts.push(cpu + (extra.length ? ' (' + extra.join(', ') + ')' : ''));
    try {
        const u = cpuUsage(), us = u.user + u.system, rss = memoryUsage().rss;
        let app = '?';
        if (state.appUs !== undefined && now > state.at) app = pct((us - state.appUs) / 10 / (now - state.at));  // us/ms -> %
        state.appUs = us;
        parts[0] += ' app ' + app + ' rss ' + Math.round(rss / 1048576) + 'MB';
    } catch (e) { /* no counters */ }
    const mi = read(root, 'meminfo'), avail = kbField(mi, 'MemAvailable'), total = kbField(mi, 'MemTotal');
    if (avail !== null && total) parts.push('mem free ' + MB(avail) + ' of ' + MB(total) + 'MB');
    try {
        const a = appmem.apps(root);
        if (a.length) parts.push('apps ' + a.length + ' ' + MB(a.reduce((s, x) => s + x.kb, 0)) + 'MB');
    } catch (e) { /* not ours to read */ }
    state.ticks = t || state.ticks;
    state.at = now;
    return parts.join(', ');
}

/** The line in the log now and then; returns stop(). */
function stats(log, opts) {
    const o = opts || {}, every = o.setInterval || setInterval, later = o.setTimeout || setTimeout;
    const state = {};
    line(state, o);                                   // the counters to start from (nothing logged)
    const tick = () => { try { log.info(line(state, o)); } catch (e) { /* the log never stops the app */ } };
    let timer = null;
    const first = later(() => { tick(); timer = every(tick, o.everyMs || EVERY_MS); if (timer && timer.unref) timer.unref(); }, o.firstMs || FIRST_MS);
    if (first && first.unref) first.unref();
    return () => { clearTimeout(first); if (timer) clearInterval(timer); };
}

module.exports = { stats, line, cpuTicks, EVERY_MS, FIRST_MS };
