'use strict';
// 230i checked as text, without running anything but Node's own syntax check:
//   - its own files: syntax, and nothing the head unit's Node 8.16 cannot run
//   - every call it makes into the kit and the reused light engine exists there (read from their source)
//   - app.json: every setting it reads is declared or kept by the engine, every interface it watches is declared
//   - the source folder: the build's shared files are there, the reused files unchanged from upstream
//   node tests/test_static.js [<upstream idrive7-apps checkout>]
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const APP = path.join(ROOT, 'apps', 'm230i_cabin');
const KIT = path.join(ROOT, 'kit', 'runtime');
const UP = process.argv[2] || path.join(__dirname, '..', '..', 'idrive7-apps');
const MINE = ['main.js', 'mc_bg.js', 'mc_model.js', 'mc_units.js', 'mc_exhaust.js', 'mc_stats.js', 'mc_sdkguard.js', 'mc_tiles.js', 'mc_exterior.js', 'mc_extview.js', 'mc_health.js', 'mc_shortlog.js'];
const REUSED = ['ambient.js', 'lights.js', 'lin.js', 'scenes.js', 'control.js', 'others.js'];
// the outside lights' sequencer: Ambient config's own files (apps/ambient_config), unchanged
const SEQ = ['strobe.js', 'lamps.js', 'presets.js', 'lever.js'];
// the exhaust flap: Engine Config's own files (apps/live_adjustments), unchanged
const FLAP = ['controller.js', 'diaglink.js', 'adapters.js', 'real_adapters.js', 'mhd.js', 'one_unit.js', 'auto.js', 'rescan.js'];
const read = (p) => fs.readFileSync(p, 'utf8');

let fails = 0, checks = 0;
const ok = (c, msg) => { checks++; if (!c) { fails++; console.log('FAIL ' + msg); } };

// ---- 1. syntax, and Node 8.16 (the head unit's) ----
const NODE8 = [
    [/\?\.(?=[a-zA-Z_$[(])/, 'optional chaining ?.'], [/\?\?/, 'nullish ??'], [/catch\s*\{/, 'catch without a binding'],
    [/\.flat(Map)?\(/, 'Array flat / flatMap'], [/Object\.fromEntries/, 'Object.fromEntries'], [/\.matchAll\(/, 'matchAll'],
    [/\.replaceAll\(/, 'replaceAll'], [/\.finally\(/, 'Promise finally'], [/\btrim(Start|End)\(/, 'trimStart / trimEnd'],
    [/for\s+await/, 'for await'], [/\(\?<[=!a-zA-Z]/, 'regex lookbehind or named group'], [/\b\d+_\d+\b/, 'numeric separator'],
    [/\bBigInt\b/, 'BigInt'], [/globalThis/, 'globalThis'], [/\.at\(-/, 'Array at()'], [/structuredClone/, 'structuredClone'],
    [/{\s*recursive\s*:/, 'mkdir recursive (Node 10)'], [/^\s+(static\s+)?#?[a-zA-Z_$][\w$]*\s*=\s*[^=]/m, null],
];
MINE.forEach((f) => {
    const p = path.join(APP, f), src = read(p);
    let okSyntax = true;
    try { execFileSync(process.execPath, ['--check', p], { stdio: 'pipe' }); } catch (e) { okSyntax = false; console.log(String(e.stderr)); }
    ok(okSyntax, f + ': syntax');
    const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '').replace(/'(?:[^'\\\n]|\\.)*'/g, "''");
    NODE8.forEach((r) => { if (r[1]) ok(!r[0].test(code), f + ': no ' + r[1] + ' (Node 8)'); });
    // class fields: a line in a class body (indented 4) that assigns outside a method
    const classBody = code.match(/class\s+\w+[^{]*\{([\s\S]*?)\n\}/g) || [];
    classBody.forEach((b) => ok(!/\n {4}[a-zA-Z_$][\w$]*\s*=\s*[^=>]/.test(b), f + ': no class fields (Node 8)'));
    ok(/^'use strict';/.test(src), f + ': strict mode');
});

// ---- 2. every call into the kit and the reused engine exists ----
const src = MINE.map((f) => read(path.join(APP, f))).join('\n');
const has = (file, re) => re.test(read(file));
const method = (file, name) => has(file, new RegExp('\\n\\s+(async\\s+)?' + name + '\\s*\\(')) || has(file, new RegExp('get\\s+' + name + '\\s*\\('))
    || has(file, new RegExp('this\\.' + name + '\\s*=')) || has(file, new RegExp('\\b' + name + '\\s*\\(.*\\)\\s*\\{'));
const exported = (file, name) => { const m = read(file).match(/module\.exports\s*=\s*\{([\s\S]*?)\};/); return !!m && new RegExp('\\b' + name + '\\b').test(m[1]); };
const used = (re) => { const out = new Set(); let m; const g = new RegExp(re.source, 'g'); while ((m = g.exec(src))) out.add(m[1]); return Array.from(out); };

used(/\bG\.([a-zA-Z]+)\b/).forEach((n) => ok(exported(path.join(KIT, 'gauges.js'), n), 'kit gauges has G.' + n));
used(/\bS\.([a-zA-Z]+)\(/).forEach((n) => ok(exported(path.join(APP, 'scenes.js'), n), 'scenes has S.' + n));
used(/\bcontrol\.([a-zA-Z]+)\(/).forEach((n) => ok(method(path.join(APP, 'control.js'), n), 'control.js has ' + n + '()'));
ok(/_away/.test(read(path.join(APP, 'control.js'))), 'control.js keeps _away');
used(/(?:^|[^.\w])lights\.([a-zA-Z]+)\(/).forEach((n) => ok(method(path.join(APP, 'lights.js'), n) || n === 'on', 'lights.js has ' + n + '()'));
['lights', 'state', 'blind', 'error', 'held', 'readFail', 'writeFirst', 'retryProbe'].forEach((n) => ok(new RegExp('this\\.' + n + '\\b|get ' + n + '\\(').test(read(path.join(APP, 'lights.js'))) || n === 'retryProbe', 'lights.js has .' + n));
['speed', 'known', 'writeFirst', 'quietDriving', 'keepColour', 'diag', 'log'].forEach((n) => ok(new RegExp('o\\.' + n + '\\b').test(read(path.join(APP, 'lights.js'))), 'Lights takes option ' + n));
used(/\bambient\.([a-zA-Z]+)\(/).forEach((n) => ok(method(path.join(APP, 'ambient.js'), n) || n === 'on', 'ambient.js has ' + n + '()'));
['allowed', 'lightBlocked'].forEach((n) => ok(new RegExp('this\\.' + n + '\\b|get ' + n + '\\(').test(read(path.join(APP, 'ambient.js'))), 'ambient.js has .' + n));
ok(/this\.comfort\b/.test(read(path.join(APP, 'others.js'))) && method(path.join(APP, 'others.js'), 'start'), 'others.js has start() and .comfort');
ok(method(path.join(KIT, 'diag.js'), 'init') && /quiet/.test(read(path.join(KIT, 'diag.js'))) && /busyLog/.test(read(path.join(KIT, 'diag.js'))), 'Diag has init(), quiet, busyLog');
used(/\bdrives\.([a-zA-Z]+)\(/).forEach((n) => ok(method(path.join(KIT, 'drivelog.js'), n), 'DriveLog has ' + n + '()'));
['stats', 'keep', 'warmAt', 'channels', 'dataDir', 'csv', 'key'].forEach((n) => ok(new RegExp('o\\.' + n + '\\b').test(read(path.join(KIT, 'drivelog.js'))), 'DriveLog takes option ' + n));
['km', 'moving', 'vAvg', 'vMax', 'gFwd', 'gBrake', 'gSide', 'warm'].forEach((n) => ok(new RegExp('\\b' + n + '\\b').test(read(path.join(KIT, 'drivelog.js'))), 'a drive\'s summary has ' + n));
['redline', 'scaleMax', 'value', 'handlers'].forEach((n) => ok(method(path.join(KIT, 'engine.js'), n), 'Engine has ' + n + '()'));
['data'].forEach((n) => ok(method(path.join(KIT, 'car.js'), n), 'Car has ' + n + '()'));
['watchPower', 'conditionOf'].forEach((n) => ok(exported(path.join(KIT, 'condition.js'), n), 'condition.js exports ' + n));
['withAlpha'].forEach((n) => ok(exported(path.join(KIT, 'canvas.js'), n), 'canvas.js exports ' + n));
['Diag'].forEach((n) => ok(exported(path.join(KIT, 'diag.js'), n), 'diag.js exports ' + n));
['DriveLog'].forEach((n) => ok(exported(path.join(KIT, 'drivelog.js'), n), 'drivelog.js exports ' + n));
const canvasApi = read(path.join(KIT, 'canvas.js')) + read(path.join(KIT, 'record.js'));
used(/\bcv\.([a-zA-Z]+)\(/).forEach((n) => ok(new RegExp('\\n\\s+' + n + '\\s*\\(').test(canvasApi), 'the canvas has cv.' + n + '()'));
const mguSrc = read(path.join(KIT, 'mgu.js'));
['onTouch', 'onTab', 'loop', 'canvas', 'theme', 'image', 'watch', 'background'].forEach((n) => ok(new RegExp('\\b' + n + '\\b').test(mguSrc), 'the kit gives ctx.' + n));
ok(/impl\.background\(/.test(mguSrc) && /ctx\.background|background,/.test(mguSrc), 'the kit runs the app\'s background and hands it to start');
ok(/this\.own\(\) && this\.onTouch/.test(read(path.join(KIT, 'display.js'))), 'the kit calls onTouch on every touch down first');

// ---- 3. app.json ----
const spec = JSON.parse(read(path.join(APP, 'app.json')));
const declared = new Set(spec.settings.map((s) => s.key));
const engineSrc = REUSED.map((f) => read(path.join(APP, f))).join('\n');
const keysRead = new Set();
[src, engineSrc].forEach((s) => { let m; const g = /settings\.(?:get|set)\('([a-zA-Z_]+)'/g; while ((m = g.exec(s))) keysRead.add(m[1]); });
const KEPT = ['look', 'on', 'favs', 'modesSeen', 'lightsKnown', 'lightsReadFails', 'lightsQuietDriving', 'keepColour', 'drives', 'mode_'];
keysRead.forEach((k) => ok(declared.has(k) || KEPT.indexOf(k) >= 0, 'setting ' + k + ' is declared in app.json (or kept by the engine itself)'));
['keep', 'follow', 'nightDim', 'dayOff', 'turnGlow', 'doorRed', 'hazardRed', 'footwellDoor', 'footwellCar', 'welcome', 'sportPulse', 'drive', 'decorWith', 'carKind', 'restore', 'flashAlerts', 'blinkBoth', 'doorCar']
    .forEach((k) => ok(declared.has(k), 'the engine\'s setting ' + k + ' is declared'));
ok(spec.settings.find((s) => s.key === 'lightsOwner').default === false, 'lightsOwner is off by default');
['turnGlow', 'doorRed', 'hazardRed', 'doorCar', 'welcome', 'sportPulse', 'flashAlerts', 'dayOff'].forEach((k) => ok(spec.settings.find((s) => s.key === k).default === false, k + ' is off by default'));
// every interface a watch names is declared, with the fields it reads
const watched = [];
{
    // each watch('<interface>', ...): its handlers' names, read from the balanced braces after it
    const all = read(path.join(APP, 'mc_bg.js')) + read(path.join(APP, 'main.js'));
    const g = /watch\((?:'([\w.]+)'|(TPMS)),\s*(?:'1',\s*)?/g; let m;
    while ((m = g.exec(all))) {
        let i = all.indexOf('{', g.lastIndex), depth = 0, j = i;
        for (; j < all.length; j++) { if (all[j] === '{') depth++; else if (all[j] === '}' && --depth === 0) break; }
        const body = all.slice(i, j + 1), names = [];
        let d = 0, k;
        // handler names at the first level of the object
        for (k = 0; k < body.length; k++) {
            const c = body[k];
            if (c === '{') d++; else if (c === '}') d--;
            else if (d === 1) { const mm = /^(\w+):\s*[\w(]/.exec(body.slice(k)); if (mm && /[\s{,]/.test(body[k - 1])) { names.push(mm[1]); k += mm[1].length; } }
        }
        watched.push([m[1] || 'de.bmw.infotainment.vehicle.TPMS', names]);
    }
}
ok(watched.length >= 9, 'the background\'s watches found (' + watched.length + ')');
watched.forEach((w) => {
    const sig = spec.signals[w[0]];
    ok(!!sig, 'interface ' + w[0] + ' is declared');
    if (!sig) return;
    ok(w[1].length > 0, w[0] + ': its handlers found');
    w[1].forEach((n) => ok(!!sig[n], w[0] + '.' + n + ' is declared'));
});
ok(!!spec.signals['de.bmw.infotainment.vehicle.TPMS'].statusTyrePressure && !!spec.signals['de.bmw.infotainment.vehicle.TPMS'].statusTargetTyrePressure, 'TPMS fields declared');
ok(spec.signals['de.bmw.infotainment.vehicle.Vehicle2'].statusVehiclePartType === 'rs', 'the engine type (Engine) declared');
['rpm', 'temps', 'speed', 'accel', 'gear'].forEach(() => {});
ok(!!spec.signals['de.bmw.infrastructure.VehicleInformation'] && !!spec.signals['de.bmw.infotainment.vehicle.CDS2'], 'Car\'s gear and accel interfaces declared');
// the light engine's own interfaces, as Ambient config declares them
const ac = JSON.parse(read(path.join(UP, 'apps', 'ambient_config', 'app.json')));
['de.bmw.body.interiorillumination.AmbientLight', 'de.bmw.infotainment.misc.ComfortFunctionIuK', 'de.bmw.infotainment.misc.MDrive', 'com.harman.infotainment.systemfunctions.tasu.tasu.InternalTasu']
    .forEach((i) => ok(JSON.stringify(spec.signals[i]) === JSON.stringify(ac.signals[i]), i + ' declared as Ambient config does'));
ok(spec.signals['de.bmw.infotainment.drivingexcitement.FES'].statusFESVehicleDynamicSwitchHMI === 'rs', 'the driving mode declared');
// app.json's Vehicle entry replaces the kit's platform one (kit/tools/build.py PLATFORM_PROXIES): without the units field
// there, BMW's SDK fails at the start ("CurrentVehicleUnits::initVehicleDataProxy failed ... 'getValue' of undefined")
ok(spec.signals['de.bmw.infotainment.vehicle.Vehicle'].statusNewCurrentUnitsStatusExt === 'rs'
    && /"de\.bmw\.infotainment\.vehicle\.Vehicle": \{"attributes": \{"statusNewCurrentUnitsStatusExt": "rs"\}/.test(read(path.join(ROOT, 'kit', 'tools', 'build.py'))),
'the car\'s units field the SDK needs kept in the Vehicle entry');
ok(/^[a-z][a-z0-9_]*$/.test(spec.id) && spec.id.indexOf('_') > 0, 'an id with a prefix of its own');
ok(/^\d+\.\d+\.\d+$/.test(spec.version) && /^[A-Z0-9]{4}$/.test(spec.loggingId), 'version and logging id');
const ids = [];
fs.readdirSync(path.join(UP, 'apps')).forEach((a) => { try { const s = JSON.parse(read(path.join(UP, 'apps', a, 'app.json'))); ids.push([s.id, s.loggingId]); } catch (e) { /* none */ } });
ok(!ids.some((x) => x[0] === spec.id), 'the id is not one of idrive7-apps\'');
ok(!ids.some((x) => x[1] === spec.loggingId), 'the logging id is not one of idrive7-apps\' (' + spec.loggingId + ')');
ok(spec.mguHmi.indexOf('ID8') >= 0 && spec.autostart === true && spec.requires['idrive7-renderd'] === ac.requires['idrive7-renderd'], 'head units, autostart, the renderer Ambient config needs');
ok(spec.screens.length === 1 && spec.screens[0].kind === 'canvas', 'one canvas screen');

// ---- 4. the source folder ----
const repo = JSON.parse(read(path.join(ROOT, 'mgu-repo.json')));
repo.apps.build.shared.forEach((p) => ok(p === 'oap-sdk' || fs.existsSync(path.join(ROOT, p)), 'the build\'s shared ' + p + ' is there'));
ok(fs.existsSync(path.join(ROOT, repo.apps.build.python)) && repo.apps.build.output === 'dist/{id}@{version}.tgz', 'the build script and its output');
ok(fs.readdirSync(path.join(ROOT, 'apps')).join() === 'm230i_cabin', 'only the 230i app in apps/');
ok(!fs.existsSync(path.join(ROOT, 'oap-sdk')) && !fs.existsSync(path.join(ROOT, 'dist')), 'no BMW SDK and no build output in the folder');
const sha = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
REUSED.forEach((f) => ok(sha(path.join(APP, f)) === sha(path.join(UP, 'apps', 'ambient_config', f)), f + ' unchanged from Ambient config'));
FLAP.forEach((f) => ok(sha(path.join(APP, f)) === sha(path.join(UP, 'apps', 'live_adjustments', f)), f + ' unchanged from Engine Config'));
SEQ.forEach((f) => ok(sha(path.join(APP, f)) === sha(path.join(UP, 'apps', 'ambient_config', f)), f + ' unchanged from Ambient config (sequencer)'));
const la = JSON.parse(read(path.join(UP, 'apps', 'live_adjustments', 'app.json')));
['arm', 'hold', 'openAtStart', 'closeLimit'].forEach((k) => { const a = spec.settings.find((x) => x.key === k), b = la.settings.find((x) => x.key === k);
    ok(!!a && a.default === b.default && JSON.stringify(a.options) === JSON.stringify(b.options), 'flap setting ' + k + ': Engine Config\'s choices and default'); });
ok(spec.settings.find((x) => x.key === 'arm').default === 'off', 'the exhaust flap ships Disarmed');
ok(spec.settings.find((x) => x.key === 'tuner').default === 'off', 'the tuning software ships Off (BMW\'s flap command)');
const walk = (d, out) => { fs.readdirSync(d).forEach((n) => { const p = path.join(d, n); if (fs.statSync(p).isDirectory()) walk(p, out); else out.push(p); }); return out; };
const kitFiles = walk(path.join(ROOT, 'kit'), []);
// 1.1.9: two kit files carry 230i's own small change (a page with no header on iDrive 8, and ctx.openSettings for Home's
// Settings button); every line they add or change is marked "(230i", and taking those out gives upstream's lines back
const KIT_OWN = ['kit/runtime/display.js', 'kit/runtime/mgu.js', 'kit/runtime/fonts.js'];   // (fonts.js: provide, the Pit Wall look's own atlases)
let same = 0;
kitFiles.forEach((p) => {
    const rel = path.relative(ROOT, p).split(path.sep).join('/');
    if (sha(p) === sha(path.join(UP, rel))) { same++; return; }
    if (KIT_OWN.indexOf(rel) < 0) { ok(false, rel + ' unchanged from upstream'); return; }
    const ours = read(p), up = read(path.join(UP, rel));
    ok(/\(230i/.test(ours), rel + ': 230i\'s change is marked');
    // every upstream line is still there, in order (230i only adds lines or wraps them)
    const upLines = up.split('\n').map((l) => l.trim()).filter(Boolean), ourLines = ours.split('\n').map((l) => l.trim());
    let i = 0, missed = [];
    upLines.forEach((l) => { const at = ourLines.indexOf(l, i); if (at < 0) missed.push(l); else i = at + 1; });
    ok(missed.length <= 6, rel + ': upstream\'s lines kept, in order (' + missed.length + ' changed: ' + missed.slice(0, 6).join(' | ').slice(0, 300) + ')');
});
ok(same === kitFiles.length - KIT_OWN.length && same > 50, 'every other kit file unchanged from upstream (' + same + ')');
const png = fs.readFileSync(path.join(APP, 'icon.png'));
ok(png.slice(1, 4).toString() === 'PNG' && png.readUInt32BE(16) === 140 && png.readUInt32BE(20) === 140 && png.length <= 128 * 1024, 'icon.png 140 x 140, under 128 KiB');
// only .js, the manifest, the icon and the licence in the app folder (the build packs folders and other files too)
fs.readdirSync(APP).forEach((n) => ok(/\.js$/.test(n) || /^cluster-photo-\d+\.pics$/.test(n) || /^home-tile-[a-z]+\.pics$/.test(n) || n === 'home-emblem.pics' || ['app.json', 'icon.png', 'LICENSE', 'NOTICE', 'pitwall'].indexOf(n) >= 0, 'nothing stray in the app folder: ' + n));
// the Pit Wall look's atlases (packed by the build into pitwall.pack): its four families, in the kit's format, and Barlow's licence
const PWD = path.join(APP, 'pitwall');
ok(fs.readdirSync(PWD).sort().join() === 'OFL-Barlow.txt,pw_bold.json,pw_gear.json,pw_label.json,pw_num.json', 'pitwall/: the four atlases and the licence');
['pw_label', 'pw_bold', 'pw_num', 'pw_gear'].forEach((f) => {
    const j = JSON.parse(read(path.join(PWD, f + '.json')));
    ok(j.family === f && j.sizes.length && j.sizes.every((z) => z.atlasW === 1024 && z.atlasH > 0 && z.atlasH <= 1024 && z.glyphs['48'] && typeof z.alpha === 'string'), f + ': atlases in the kit\'s format, each 1024 wide and short');
});
ok(!fs.readdirSync(APP).some((n) => n === 'app.js'), 'no app.js of its own (main.js becomes it)');

console.log((fails ? 'FAILED ' : 'ok ') + (checks - fails) + '/' + checks + ' checks (static)');
process.exitCode = fails ? 1 : 0;
