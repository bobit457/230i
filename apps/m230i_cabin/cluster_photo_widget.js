'use strict';
// Standalone static photo producer. No vehicle I/O, camera, service changes,
// OEM content IDs, map takeover or auto-focus. This is an off-car prototype.
const fs = require('fs');
const path = require('path');
const APP = 'm230i_photo_widget';
const TARGET = 'm230iphoto';
const ROOM = { x: 850, y: 235, w: 540, h: 380 };
const INSTALLED_CLIENT = '/var/opt/cluster-render/current/cluster_render_client.js';
const REGISTRATION = '/var/opt/m230i-photo-widget/current/cluster-render.d/m230iphoto';
function installedFile(ext) {
    try {
        const f = fs.lstatSync(REGISTRATION + ext);
        return 'regular=' + f.isFile() + ' uid=' + f.uid +
            ' mode=' + (f.mode & 511).toString(8) + ' bytes=' + f.size;
    } catch (e) { return String(e.code || 'unreadable').slice(0,32); }
}
function targetSummary(value) {
    return typeof value === 'string' ? value.split(',').map(x => x.trim())
        .filter(x => /^[a-z0-9]+:[0-9]+x[0-9]+$/.test(x)).slice(0,20).join(',') : '';
}
function ownDropInStatus(value) {
    if (typeof value !== 'string') return 'status response unavailable';
    const prefix = 'drop-in ';
    const own = value.split('\n').find(x => x.indexOf(prefix) === 0 &&
        (x.indexOf('loaded ' + REGISTRATION + '.conf') === prefix.length ||
         x.indexOf('skipped ' + REGISTRATION + '.conf:') === prefix.length));
    if (!own) return 'photo registration not listed in renderer status';
    return own.slice(prefix.length).replace(REGISTRATION + '.conf','photo registration').slice(0,200);
}

function readPhoto(dir) {
    const meta = JSON.parse(fs.readFileSync(path.join(dir, 'photo.json'), 'utf8'));
    if (meta.width !== ROOM.w || meta.height !== ROOM.h || meta.format !== 'rgba8') {
        throw new Error('Unexpected image format or dimensions');
    }
    const pixels = fs.readFileSync(path.join(dir, 'photo.rgba'));
    if (pixels.length !== ROOM.w * ROOM.h * 4) throw new Error('Invalid RGBA length');
    return pixels;
}
function openAlbum(dir) {
    const meta = JSON.parse(fs.readFileSync(path.join(dir, 'album.json'), 'utf8'));
    if (meta.width !== ROOM.w || meta.height !== ROOM.h || meta.format !== 'rgba8' ||
        !Array.isArray(meta.frames) || !meta.frames.length || meta.frames.length > 200 ||
        meta.frames.some(f => typeof f !== 'string' || !/^[0-9]{3}\.rgba$/.test(f))) {
        throw new Error('Invalid album manifest');
    }
    function frame(i) {
        const pixels = fs.readFileSync(path.join(dir, meta.frames[i]));
        if (pixels.length !== ROOM.w * ROOM.h * 4) throw new Error('Invalid album frame');
        return pixels;
    }
    return { length: meta.frames.length, frame: frame };
}
function start(options) {
    const album = options.album || (options.albumDirectory ? openAlbum(options.albumDirectory) : null);
    if (album && (!Number.isInteger(album.length) || album.length < 1 || album.length > 200 || typeof album.frame !== 'function')) throw new Error('Invalid album provider');
    const pixels = album ? null : readPhoto(options.directory || __dirname);
    const seconds = options.intervalSeconds === undefined ? 15 : options.intervalSeconds;
    if (!Number.isFinite(seconds) || seconds < 5 || seconds > 300) throw new Error('Interval must be 5–300 seconds');
    if (album && typeof options.isParked !== 'function') throw new Error('Album requires explicit verified stationary-state callback');
    function parked() {
        try { return !album || options.isParked() === true; } catch (_) { return false; }
    }
    const clock = options.clock || { now: Date.now, setInterval, clearInterval };
    let index = 0, timer = null, nextAt = 0;
    function clearTimer() {
        if (timer !== null) { clock.clearInterval(timer); timer = null; }
    }
    const ClusterRender = require(options.client || INSTALLED_CLIENT).ClusterRender;
    if (!options.socket) throw new Error('Prototype requires an explicit test socket; no implicit vehicle connection');
    const cr = new ClusterRender(APP, options.socket);
    let ref = 0;
    let closed = false, diagnosticTimer = null;
    const diagnostic = msg => {
        if (typeof options.onDiagnostic === 'function') {
            try { options.onDiagnostic(msg); } catch (_) {}
        }
    };
    function stop(reason) {
        if (closed) return;
        closed = true;
        clearTimer();
        if (diagnosticTimer !== null) { clearTimeout(diagnosticTimer); diagnosticTimer = null; }
        if (ref) cr.drop(ref);
        ref = 0;
        cr.close();
        if (typeof options.onStopped === 'function') options.onStopped(reason);
    }
    cr.on('ready', () => {
        if (closed) return;
        if (!parked()) { stop('Park state lost'); return; }
        const targets = targetSummary(cr.targets);
        const target = targets.split(',').find(x => x === TARGET + ':2240x896');
        if (cr.backend !== 'id8' || !target) {
            // Read-only diagnostic: no layer is created on any target.
            // Never fall back to map, panel, HUD, guide or another app's widget.
            diagnostic('renderer hello: backend=' + (cr.backend === 'id8' || cr.backend === 'id7' ? cr.backend : 'unknown') +
                ' targets=' + (targets || 'none'));
            diagnostic('photo config: ' + installedFile('.conf'));
            diagnostic('photo preview: ' + installedFile('.png'));
            const finish = () => stop('dedicated ID8 target missing');
            if (typeof cr.status !== 'function') { diagnostic('renderer status unsupported'); finish(); return; }
            cr.once('status', value => {
                if (closed) return;
                diagnostic(ownDropInStatus(value));
                finish();
            });
            diagnosticTimer = setTimeout(() => {
                if (!closed) { diagnostic('renderer status response timed out'); finish(); }
            }, 600);
            try { cr.status(); } catch (_) { diagnostic('renderer status request failed'); finish(); }
            return;
        }
        if (!ref) {
            ref = cr.image({
                target: TARGET, klass: 'ambient', x: ROOM.x, y: ROOM.y,
                w: ROOM.w, h: ROOM.h, iw: ROOM.w, ih: ROOM.h,
                visible: true, exclusive: false, contend: false, prewarm: false,
                preload: false, remember: false, yield: true, z: 0
            });
            let uploaded = false;
            try { uploaded = !!ref && cr.pixels(ref, null, album ? album.frame(index) : pixels); }
            catch (e) { console.error('Image load failed: ' + e.message); }
            if (!uploaded) {
                console.error('Refused: image layer or upload invalid');
                stop('image upload failed');
                return;
            }
        }
        if (album && timer === null) {
            nextAt = clock.now() + seconds * 1000;
            timer = clock.setInterval(() => {
                if (closed || !ref) { clearTimer(); return; }
                if (!parked()) { stop('Park state lost'); return; }
                if (album.length <= 1 || clock.now() < nextAt) return;
                index = (index + 1) % album.length;
                try {
                    if (!cr.pixels(ref, null, album.frame(index))) { stop(); return; }
                } catch (e) { console.error('Album stopped: ' + e.message); stop(); return; }
                nextAt = clock.now() + seconds * 1000;
            }, 250);
        }
        if (typeof options.onReady === 'function') options.onReady();
        console.log(album ? 'Parked photo album ready.' : 'One static image provided to dedicated widget.');
    });
    cr.on('disconnected', () => {
        if (album) { stop('renderer disconnected'); return; }
        clearTimer();
        // Prevent the client replaying a layer before checking the next hello.
        if (ref) cr.drop(ref);
        ref = 0;
    });
    cr.on('refused', (op, id, reason) => {
        console.error('Renderer refused ' + op + ': ' + reason);
        stop('renderer refused image');
    });
    cr.on('quarantine', reason => { if (reason) stop('renderer quarantine'); });
    cr.connect();
    return { stop: stop };
}
if (require.main === module) {
    const args = process.argv.slice(2);
    // Explicit mock only in this development package; no live-car startup.
    if (args.length !== 2 || args[0] !== '--mock-socket' || !args[1].startsWith('/tmp/')) {
        console.error('Usage (off-car only): CLUSTER_CLIENT=/path/to/client.js node photo-widget.js --mock-socket /tmp/test.sock');
        process.exitCode = 2;
    } else {
        const app = start({ socket: args[1], client: process.env.CLUSTER_CLIENT });
        process.once('SIGINT', app.stop);
        process.once('SIGTERM', app.stop);
    }
}
module.exports = { start, readPhoto, openAlbum, ROOM };

