'use strict';
/**
 * mc_bg.js - 230i's part that runs from the head unit's start (app.json "autostart"), with or without its screen:
 *
 *   - the ambient light engine, ONLY once the driver has switched "230i changes the ambient light" on in the app
 *     (setting lightsOwner, off by default). Until then nothing talks to the body controller: no reads, no writes.
 *     The engine is Ambient config's (cauliflowermossgrape/idrive7-apps, MIT, car-run on many BMWs): ambient.js,
 *     lights.js, lin.js, scenes.js, control.js and others.js, unchanged, wired as Ambient config's own background wires
 *     them, without its strobe, light show and flasher lever (left out of 230i on purpose);
 *   - each drive's summary (kit/runtime/drivelog.js, as Warm-Up keeps it);
 *   - the car's status values for the Car page (range, fuel, 12 V battery, outside temperature);
 *   - a line in the log once a minute with the head unit's processor and memory use (mc_stats.js).
 * Everything but the ambient light only reads.
 *
 *   const bg = await background({ settings, signals, log, dataDir });
 *   bg.owner() -> lights on (the driver switched it on)      bg.engine() -> { lights, control } | null
 *   bg.setOwner(on) -> switches the engine on / off (off: every light back to the car's own at once)
 *   bg.ambient, bg.others, bg.drives, bg.live ({ speed, rpm, oil, coolant, odo, range, fuel, soc12, outside, ... })
 *   bg.on('change', fn): the engine started or stopped, or a light state changed
 */
const EventEmitter = require('events');
const { Diag } = require('./kit/diag');
const { watchPower, conditionOf } = require('./kit/condition');
const { DriveLog } = require('./kit/drivelog');
const Engine = require('./kit/engine');
const { Ambient } = require('./ambient');
const { Lights } = require('./lights');
const { Control } = require('./control');
const { Others } = require('./others');
const S = require('./scenes');
const { turnOf, doorsOf, DAY_NIGHT } = require('./mc_carsays');
const { stats } = require('./mc_stats');
const Car = require('./cluster_park_signals').withParkEvidence(require('./kit/car'));
const {createAlbumControl} = require('./cluster_album_control');
const { trips } = require('./mc_trips');
const {createPerformanceControl} = require('./cluster_performance');
const {telemetry} = require('./cluster_performance_data');

// Ambient config's timings (main.js there)
const READ_FAILS = 3;               // light reads that failed in a row: the body module's write is tried first from then
const FIND_LATER_MS = 15000;        // lights known from an earlier start: read again once the first colour is out and the
                                    // engine unit has been looked for (230i 1.1.8: 5 s in 1.1.7, when the two met on the link)
const FAULT_RECHECK_MS = 30000;     // a light faulty at the search: read again this long after our colour is on
const RETRY_MS = 120000;            // lights that did not answer: asked again every 2 min while the car is in use
const IDLE_MS = 15 * 60000;         // without the car's own state: not driven nor the app used this long = parked and left
// 230i 1.1.11: the head unit on again after its sleep (WELCOME_SCREEN): its diagnostic link takes a moment before it
// carries a request (Bo's 1.1.10 log: the first two writes right after it got no answer, 3 and 589 ms). The ambient
// writes wait this long after it wakes, and until the link says it is there (WAKE_MAX_MS at most), then go as before.
const WAKE_SETTLE_MS = 1500;
const WAKE_MAX_MS = 5000;
const G0 = 9.80665;
const sc = (raw, f, o, bad) => (typeof raw === 'number' && isFinite(raw) && raw !== bad ? raw * f + o : null);
const msg = (e) => String((e && e.message) || e);

/* The vehicle state from either of the car's two copies (Ambient config's conditionFrom). */
function conditionFrom(v) {
    const n = conditionOf(v && v.statusConditionVehicle);
    if (n !== undefined) return n;
    const p = v && v.controlBasePartialNetworks;
    if (p === 0 || p === 'KEINE_KOMMUNIKATION') return 1;
    return conditionOf(typeof p === 'string' ? p.replace(/^KOM_/, '') : p);
}

async function background(bg) {
    const { settings, signals, log } = bg;
    const events = new EventEmitter();
    // the processor and memory in the log once a minute (mc_stats.js: read-only, for the QR log)
    stats(log);
    const owner = () => settings.get('lightsOwner') === true;
    const watch = (iface, handlers, opts) => (signals && signals.watch
        ? Promise.resolve(signals.watch(iface, '1', handlers, log, opts)).catch((e) => { log.warn(iface + ': ' + msg(e)); return null; })
        : Promise.resolve(null));

    // ---- the driving mode and BMW's own colour slots (reads; a write only by hand, with lights on) ----
    let eng = null;                 // { diag, lights, control } while the engine runs
    const ambient = new Ambient({ settings, signals, log });
    // never a write of BMW's colour slots before the driver has switched the light on in the app
    ambient.allowed = () => owner() && !!eng && !eng.control._away && !eng.lights.held;
    ambient.inventory('finding');
    await ambient.start().catch((e) => log.warn('ambient: ' + msg(e)));
    // another ambient app's service (IterioDev's Comfort) writing the same lights: ours stand aside (others.js)
    const others = new Others({ log }).start();

    // ---- what the car says: whether someone is in it, day or night, turn signals, doors ----
    let carState, stateSeen = false, activeT = Date.now(), headUnitOff = false, night = null, turn = null, doors = [];
    const isAway = () => (carState !== undefined && carState <= 3) || (headUnitOff && !(carState >= 7));
    // One session per app process, allocated only when the UI is opened.
    // Do not write a persistent enable flag or start an album at autostart.
    let screenSession = null, shuttingDown = false;
    const performance=telemetry(), gaugeProviders={vehicle:null,cds:null,fes:null};
    const gaugeSnapshot=()=>performance.snapshot({
        vehicle:!!(gaugeProviders.vehicle&&gaugeProviders.vehicle.available===true),
        cds:!!(gaugeProviders.cds&&gaugeProviders.cds.available===true),
        fes:!!(gaugeProviders.fes&&gaugeProviders.fes.available===true)
    });
    const albumSessionActive = () => !shuttingDown && !headUnitOff &&
        !(carState !== undefined && (carState <= 3 || carState === 12));
    const checkAlbumPower = () => {
        if (screenSession && screenSession.albumControl.enabled() && !albumSessionActive())
            screenSession.albumControl.stop('Off — vehicle switching off or away');
        if (!albumSessionActive()) {
            performance.reset();
            if(screenSession&&screenSession.performanceControl.enabled())screenSession.performanceControl.stop('Off - vehicle switching off or away');
        }
    };
    const getScreenSession = () => {
        if (!screenSession) {
            const car = new Car(bg, ['rpm', 'speed', 'temps', 'accel', 'gear', 'condition']);
            const albumControl = createAlbumControl(bg, car, () => events.emit('change'),
                {sessionActive: albumSessionActive});
            const performanceControl=createPerformanceControl(bg, car, {
                sessionActive:albumSessionActive, snapshot:gaugeSnapshot, changed:()=>events.emit('change')
            });
            screenSession = {car, albumControl, performanceControl};
        }
        return screenSession;
    };
    // each drive's modes and flap, for Settings > Trip summary (mc_trips.js, 1.1.11): told what is heard, nothing polled
    const tripLog = trips({ dataDir: bg.dataDir, log, drive: () => (drives.drives() || [])[0] });
    ambient.on('change', () => tripLog.mode((ambient.variant && ambient.variant()) || ambient.mode()));
    if (bg.app && typeof bg.app.on === 'function') bg.app.on('shutdown', () => {
        shuttingDown = true;
        checkAlbumPower();
        tripLog.end('the head unit shut down');
    });
    const awayNow = () => { if (eng) eng.control.away(isAway() || (!stateSeen && Date.now() - activeT > IDLE_MS)); };
    const active = () => { activeT = Date.now(); if (!stateSeen) awayNow(); };
    const powerFns = [];            // (1.1.11) the light engine's wake settle, on the same watch
    // (the settle first: awayNow can start the writes at once)
    watchPower(signals, log, (on) => { headUnitOff = !on; powerFns.forEach((f) => f(on)); checkAlbumPower(); awayNow(); });
    const sources = new Set();
    const onCondition = (field) => (v) => {
        const n = conditionFrom(v);
        if (n === undefined) return;
        if (!sources.has(field)) { sources.add(field); log.info('vehicle state: from ' + field + ' (' + n + ')'); }
        stateSeen = true; carState = n; checkAlbumPower(); awayNow(); tripLog.state(n);
    };
    watch('de.bmw.infrastructure.VehicleCondition', { VehicleCondition: onCondition('VehicleCondition'), vehicleConditionNoCrc: onCondition('vehicleConditionNoCrc') });
    watch('de.bmw.infotainment.vehicle.Vehicle', {
        statusNewCurrentUnitsStatusExt: (v) => performance.handlers.units(v),
        statusDayNightChangeOver: (v) => {
            const x = v && typeof v === 'object' ? v.dayNightChangeOver : v, c = typeof x === 'string' ? DAY_NIGHT[x] : x;
            if (c === 1 || c === 2) { night = c === 2; if (eng) eng.control.night(night); }
        },
    }).then(s=>{gaugeProviders.vehicle=s;});
    watch('de.bmw.body.Light', { StatusFunctionsIndicators: (v) => { turn = turnOf(v); if (eng) eng.control.turn(turn); } });
    watch('de.bmw.body.DoorsWindowsRoofMirrors', { CentralLockingSystemAndPanelStatus: (v) => { doors = doorsOf(v); if (eng) eng.control.doors(doors); } });
    const idle = setInterval(() => { if (!stateSeen) awayNow(); }, 30000);
    if (idle.unref) idle.unref();

    // ---- each drive, and the Car page's values (Warm-Up's reads and scalings) ----
    const engine = new Engine({ settings, dataDir: bg.dataDir, log });
    const drives = new DriveLog({ settings, key: 'drives', channels: ['oil', 'coolant'], dataDir: bg.dataDir, csv: () => false,
        stats: true, keep: 20, warmAt: () => settings.get('warmOil') });
    const live = { speed: null, rpm: null, oil: null, coolant: null, gLong: null, gLat: null, torque: null, odo: null,
        range: null, fuel: null, soc12: null, outside: null, at: {} };
    const put = (k, v) => { live[k] = v; if (v !== null) live.at[k] = Date.now(); };
    watch('de.bmw.infotainment.vehicle.CDS', {
        statusEngineSpeed2: (x) => { performance.handlers.rpm(x); const r = sc(x && x.actualValueRPMEngineCrankshaft, 0.25, 0, 65535); put('rpm', r); if (r !== null) drives.rpm(r); },
        statusEngineTemperature: (x) => {
            const o = sc(x && x.temperatureEngineOilDrive, 1, -48, 255), c = sc(x && x.temperatureEngineDrive, 1, -48, 255);
            put('oil', o); put('coolant', c);
            if (o !== null) drives.value('oil', o);
            if (c !== null) drives.value('coolant', c);
        },
        statusBattery2: (x) => { const c = x && x.conditionBatteryChargingCondition; put('soc12', typeof c === 'number' && c >= 0 && c <= 100 ? c : null); },
    }).then(s=>{gaugeProviders.cds=s;});
    watch('de.bmw.infotainment.vehicle.Vehicle2', Object.assign({
        statusCarSpeed2: (x) => {
            const k = sc(x && x.speedVehicleCentreOfGravity, 0.015625, 0, 65535);
            put('speed', k !== null && k < 400 ? k : null);
            if (k !== null && k > 1 && k < 400) active();
        },
    }, engine.handlers()));
    watch('de.bmw.infotainment.vehicle.CDS2', {
        statusLongitudinalAccelerationMassCenter: (x) => { const a = sc(x && x.longitudinalAccelerationCentreOfGravity, 0.002, -65, 65535); put('gLong', a === null ? null : a / G0); },
        statusLateralAccelerationMassCenter: (x) => { const a = sc(x && x.lateralAccelerationCentreOfGravity, 0.002, -65, 65535); put('gLat', a === null ? null : a / G0); },
    });
    watch('de.bmw.infotainment.drivingexcitement.FES', {
        statusActualValueTorque2: (x) => { performance.handlers.torque(x); const raw = x && x.actualValueTorqueCrankshaft; put('torque', typeof raw === 'number' && raw < 4095 ? raw * 0.5 - 1023.5 : null); },
        statusSwitchDriveDynamicSport2: (x) => performance.handlers.boost(x),
        displaySportPowertrain: (x) => performance.handlers.power(x),
    }).then(s=>{gaugeProviders.fes=s;});
    watch('de.bmw.infotainment.KombiIF', {
        statusRangeTankStatus: (x) => {
            const m = x && x.mileageKilometre, r = x && x.range, f = x && x.fluidLevelFuelTank;
            if (typeof m === 'number' && m >= 0 && m < 16777215) put('odo', m);
            put('range', typeof r === 'number' && r >= 0 && r < 4095 ? r : null);
            put('fuel', typeof f === 'number' && f >= 0 && f < 255 ? f : null);
        },
    });
    watch('de.bmw.infrastructure.EnvironmentalInformation', {
        ExteriorTemperature: (x) => { const r = x && x.temperatureExterior; put('outside', typeof r === 'number' && r !== 255 ? r * 0.5 - 40 : null); },
    });
    const sampler = setInterval(() => {
        const kw = typeof live.torque === 'number' && typeof live.rpm === 'number' ? live.torque * live.rpm / 9549 : null;
        drives.sample({ speed: live.speed, odo: live.odo, gLong: live.gLong, gLat: live.gLat, kw });
    }, 1000);
    if (sampler.unref) sampler.unref();

    // ---- the ambient light engine (only with lightsOwner on) ----
    let starting = null;            // the engine's start under way (two quick presses start it once)
    function startEngine() {
        if (eng) return Promise.resolve(eng);
        if (!starting) starting = makeEngine().then((e) => { starting = null; return e; }, (e) => { starting = null; throw e; });
        return starting;
    }
    async function makeEngine() {
        log.info('lights: 230i changes the ambient light (switched on in the app)');
        const diag = await new Diag(signals, log).init();
        diag.quiet = true; diag.busyLog = false;
        S.setDecor(settings.get('decorWith'));
        const lights = new Lights({ diag, log, known: settings.get('lightsKnown'),
            writeFirst: (Number(settings.get('lightsReadFails')) || 0) >= READ_FAILS,
            quietDriving: settings.get('lightsQuietDriving') === true, keepColour: settings.get('keepColour') === true,
            speed: () => live.speed });
        lights.on('quietDriving', () => settings.set('lightsQuietDriving', true));
        const control = new Control({ settings, lights, ambient, log });
        const sync = () => lights.block(ambient.lightBlocked || !owner());
        ambient.on('change', sync);
        sync();
        control.start();
        lights.on('change', () => { ambient.inventory(lights.state); events.emit('change'); });
        lights.on('found', (l) => settings.set('lightsKnown', l));
        // beside IterioDev's Comfort with its ambient on: ours hold their writes
        const beside = () => {
            lights.hold('comfort', others.comfort);
            if (others.comfort) log.warn('lights: IterioDev\'s Comfort tool has its ambient on, 230i stands aside until it is off or gone');
            events.emit('change');
        };
        others.on('change', beside);
        beside();
        let retry = null, faultCheck = null;
        const again = () => { clearTimeout(retry); retry = setTimeout(() => { if (control._away || !owner()) again(); else find(); }, RETRY_MS); };
        const counted = (l) => {
            const n = Number(settings.get('lightsReadFails')) || 0;
            if (l.length && !lights.blind && !lights.readFail) { if (n) settings.set('lightsReadFails', 0); }
            else if (!l.length && lights.readFail && !control._away) {
                settings.set('lightsReadFails', n + 1);
                if (n + 1 >= READ_FAILS && !lights.writeFirst) { lights.writeFirst = true; log.info('lights: the reads failed ' + (n + 1) + ' times: the write is tried first from now'); }
            }
            clearTimeout(retry);
            if (!l.length || lights.retryProbe) again();
            events.emit('change');
            return l;
        };
        const find = (force) => {
            if (!owner()) return Promise.resolve([]);
            if (control._away) { again(); return Promise.resolve([]); }
            return lights.find(force ? { force: true } : undefined).then(counted, (e) => { log.warn('lights: ' + msg(e)); again(); return []; });
        };
        setTimeout(find, lights.lights.length ? FIND_LATER_MS : 0);
        lights.on('change', () => {
            if (faultCheck || lights.state !== 'ours' || !lights.lights.some((l) => l.fault)) return;
            faultCheck = setTimeout(() => {
                log.info('lights: ' + lights.lights.filter((l) => l.fault).map((l) => l.name).join(', ') + ' reported a fault at the search: read again, the lights on');
                find();
            }, FAULT_RECHECK_MS);
        });
        settings.onChange((key) => {
            if (key === 'nightDim' || key === 'dayOff') control.night(null);
            if (key === 'decorWith') { S.setDecor(settings.get('decorWith')); lights.redraw(); }
            if (key === 'follow') control.apply();
            if (key === 'turnGlow' || key === 'doorRed' || key === 'hazardRed' || key === 'drive' || key === 'blinkBoth' || key === 'footwellDoor' || key === 'footwellCar') control.signals();
            if (key === 'doorCar') control.carDoorSetting();
            if (key === 'lightsOwner') { sync(); if (owner()) find(); events.emit('change'); }
        });
        // what the car said before the engine started
        if (night !== null) control.night(night);
        if (turn) control.turn(turn);
        if (doors.length) control.doors(doors);
        // Stop all (kit/panic.js, from any app): the lights hold their writes until it ends
        if (bg.onPanic) bg.onPanic((on) => { lights.hold('panic', !!on); events.emit('change'); });
        // the head unit on again after its sleep: the writes wait for its link to settle (WAKE_SETTLE_MS, 1.1.11)
        let wasOff = false, settle = null;
        powerFns.push((pon) => {
            if (!pon) { wasOff = true; return; }
            if (!wasOff) return;
            wasOff = false;
            clearTimeout(settle);
            const t0 = Date.now();
            lights.hold('wake', true);
            log.info('lights: the head unit is on again: the writes wait ' + WAKE_SETTLE_MS + ' ms for its link');
            const go = () => {
                const waited = Date.now() - t0;
                if (!diag.available && waited < WAKE_MAX_MS) { settle = setTimeout(go, 250); return; }
                settle = null;
                log.info('lights: writing again after the wake (' + waited + ' ms' + (diag.available ? '' : ', the link not there yet') + ')');
                lights.hold('wake', false);
            };
            settle = setTimeout(go, WAKE_SETTLE_MS);
        });
        eng = { diag, lights, control, lookAgain: () => find(true) };
        awayNow();
        events.emit('change');
        return eng;
    }

    async function setOwner(on) {
        on = !!on;
        if (on === owner() && (!on || eng)) return eng;
        settings.set('lightsOwner', on);
        log.info('lights: ' + (on ? 'switched on in the app' : 'switched off in the app: every light back to the car\'s own'));
        if (on) return startEngine();
        events.emit('change');
        return eng;
    }

    if (owner()) await startEngine().catch((e) => log.warn('lights: ' + msg(e)));
    return {
        ambient, others, drives, live, engine, events, owner, setOwner, active, getScreenSession, trips: tripLog,
        engineOn: () => eng,
        away: () => isAway(),
    };
}

module.exports = { background, conditionFrom, IDLE_MS, FIND_LATER_MS, WAKE_SETTLE_MS, WAKE_MAX_MS };
