'use strict';
/**
 * mc_exhaust.js - the Exhaust page's flap control, wired the way Engine Config's main.js wires it
 * (idrive7-apps, apps/live_adjustments), without its tune, xDrive, steering-wheel and data-log parts.
 *
 * Engine Config's own files do the work, copied unchanged (see NOTICE):
 *   controller.js  the only module that sends a flap command (BMW's 2F 60FD on the DME at 0x12, or MHD's own flap
 *                  setting with MHD picked); Disarmed it simulates and sends nothing, not even reads
 *   auto.js        what the flap should do: the buttons, Drive mode, Hold, the Close rpm guard, the no-rpm fail-safe
 *   diaglink.js, adapters.js, real_adapters.js, mhd.js, one_unit.js, rescan.js
 *
 * Nothing goes to the car until the setting "Exhaust flap" (key arm) is Armed. It ships Disarmed, and the page arms it
 * only with a second press (the kit's confirm). Disarming hands the flap back to the car (OEM) first.
 * The engine unit is looked for only once the flap is Armed: while Disarmed this module opens no diagnostic link.
 */
const { Controller, REFRESH_KEYS } = require('./controller');
const { AutoFlap } = require('./auto');
const { rescan, EVERY_MS: RESCAN_MS } = require('./rescan');

const FES = 'de.bmw.infotainment.drivingexcitement.FES';
const RPM_STALE_MS = 5000;          // the Close rpm guard's engine speed counts this long after the car last sent one
// Armed when the app starts: the engine unit is looked for this long after the link is set up, so the ambient light's
// first writes go out first (230i 1.1.8: at 1.1.7's start they and the look-up went at once, and the link said busy).
// A press on the page, or arming it by hand, doesn't wait.
const AT_START_MS = 5000;
// The hold sends the same mode again every 15 s (or 5 s): the flap is read back (22 62FD, 22 64FD) after a change of
// mode, and after a repeat only once this long since the last read-back (230i 1.1.8: two reads fewer per repeat).
const READBACK_MS = 60000;

/**
 * exhaust(ctx, car, changed): the flap for the page. car is the kit's Car (rpm and condition read);
 * changed() asks for a repaint. opts.setInterval for the tests.
 */
/**
 * The flap's state for the page from the controller's: { flap: 'OPEN'|'CLOSED'|'OEM'|null, by: 'read'|'accepted'|'refused'|'none' }.
 * read: the car read it back; accepted: the engine unit accepted that mode (not read back); refused: it did not take it.
 */
function flapNow(st) {
    if (['OPEN', 'CLOSED', 'OEM'].indexOf(st.confirmed) >= 0) return { flap: st.confirmed, by: 'read' };
    if (st.accepted === true && ['OPEN', 'CLOSED', 'OEM'].indexOf(st.requested) >= 0) return { flap: st.requested, by: 'accepted' };
    return { flap: null, by: st.accepted === false ? 'refused' : 'none' };
}

function exhaust(ctx, car, changed, opts) {
    const { settings, log } = ctx;
    const o = opts || {};
    const every = o.setInterval || setInterval;
    const later = o.setTimeout || setTimeout;
    const atStartMs = o.atStartMs != null ? o.atStartMs : AT_START_MS;
    let go = null;                  // ends the wait at the app's start early (a press)
    const controller = new Controller(ctx);
    let panicked = false, started = null, up = false;     // up: start() done (the engine unit looked for)
    const repaint = () => { if (changed) changed(); };

    // the Close rpm guard's engine speed: live and fresh only, never the demo drive
    const rpm = () => {
        const d = car.data();
        if (d.demo || !Number.isFinite(d.rpm) || d.rpm < 0 || !car.lastCar || Date.now() - car.lastCar > RPM_STALE_MS) return null;
        return d.rpm;
    };
    const auto = new AutoFlap({ controller, get: (k) => settings.get(k), set: (k, v) => settings.set(k, v), rpm, log, onChange: repaint,
        ignitionOn: () => { const d = car.data(); return !d.demo && d.condition >= 7; },
        ignitionOff: () => { const d = car.data(); return !d.demo && d.conditionKnown !== false && d.condition < 7; },
        ready: () => !panicked });

    const repick = controller.repick.bind(controller);
    controller.repick = async () => { const state = await repick(); await auto.dmeRead(state.confirmed); return state; };
    // Stop all (kit/panic.js) from any app: the flap handed back to the car, and nothing else goes out until it ends
    const setMode = controller.setMode.bind(controller);
    let sending = null;             // the mode of the command going out through here (its read-back is the one below)
    const send = (mode) => {
        sending = mode;
        return setMode(mode).then((st) => { sending = null; return st; }, (e) => { sending = null; throw e; });
    };
    controller.setMode = (mode) => (panicked && mode !== 'OEM' ? Promise.resolve(controller.state) : send(mode).then((s) => { said(); return s; }));
    // the read-back after a command: a repeat of the mode read back less than READBACK_MS ago keeps that read-back
    // (Engine Config's controller reads back after every command; the refresh's and the look-up's reads are unchanged)
    const now = o.now || Date.now;
    const readBack = controller._readBack.bind(controller);
    let lastRead = null;            // { mode, at, confirmed, adapter } of the last read-back after a command
    controller._readBack = async () => {
        const st = controller.state, mode = sending && sending === st.requested ? sending : null, t = now();
        const r = lastRead;
        if (mode && st.accepted && r && r.mode === mode && r.adapter === controller.adapter && t - r.at < READBACK_MS) {
            st.confirmed = r.confirmed;
            return;
        }
        await readBack();
        if (mode) lastRead = st.accepted ? { mode, at: t, confirmed: st.confirmed, adapter: controller.adapter } : null;
    };
    // the flap as the page shows it: read back from the car when it answers, else the mode the engine unit accepted
    // (a G42's DME takes the command but its read-back, 22 62FD / 22 64FD, never says where the flap is)
    // (the controller's own "mode ... confirmed=" line is written before its read-back: this one says what came of it)
    let lastSaid = null;
    function said() {
        if (!controller.real) return;
        const f = flapNow(controller.state), k = f.flap + ' ' + f.by;
        if (f.by === 'none' || f.by === 'refused' || k === lastSaid) return;    // the hold's resends: logged once
        lastSaid = k;
        log.info('exhaust: flap ' + f.flap + (f.by === 'read' ? ', read back from the engine unit' : ', accepted by the engine unit (it does not report the position)'));
    }
    const panic = (on) => {
        panicked = !!on;
        if (panicked && (controller.state.requested !== 'OEM' || ['OPEN', 'CLOSED'].indexOf(controller.state.confirmed) >= 0)) {
            setMode('OEM').then(repaint).catch((e) => log.error('exhaust stop all', e));
        }
        repaint();
    };
    if (ctx.onPanic) ctx.onPanic(panic);

    const armed = () => settings.get('arm') === 'on';
    /** Started once the flap is Armed: the driving mode watched, the rpm guard ticking, the engine unit looked for. */
    function start(atAppStart) {
        if (started) return started;
        const wait = () => (new Promise((res) => {
            const done = () => { go = null; res(); };
            later(done, atStartMs);
            go = done;
        }));
        started = (async () => {
            ctx.signals.watch(FES, '1', {
                statusFESVehicleDynamicSwitchHMI: (s) => {
                    const p = auto.driveMode(s && s.actualValueModeDrivingExperience);
                    if (p) p.then(repaint);
                },
            }, log).then((s) => log.info('exhaust: drive mode ' + (s && s.error ? 'error: ' + s.error : 'subscribed')));
            every(() => { auto.tick().catch((e) => log.error('exhaust rpm', e)); }, 250);
            // at the app's start: the look-up waits, counted from when the link is set up (the controller's start
            // sets it up, then refreshes: that first refresh waits)
            if (atAppStart && atStartMs > 0) {
                controller.refresh = async () => { delete controller.refresh; await wait(); return controller.refresh(); };
            }
            await controller.start();        // read-only: finds the engine unit and reads the flap, never moves it
            delete controller.refresh;
            // only a change of the link: it can be told "available" again while it already is (230i 1.1.7: just as
            // the Exterior page set up its own link, this looked for the engine unit again and sent the flap again)
            let linkOn = !!(controller.link && controller.link.available);
            if (controller.link) controller.link.onAvailable((on) => {
                if (!!on === linkOn) return;
                linkOn = !!on;
                controller.refresh().then(() => (on ? auto.linkUp() : null)).then(repaint).catch((e) => log.error('exhaust link', e));
            });
            const lost = () => armed() && !(controller.ident && controller.ident.present);
            every(rescan({ car, dmeLost: lost, xdrive: { enabled: false }, controller, log, repaint }), RESCAN_MS);
            log.info('exhaust ready (source=' + controller.source + ', adapter=' + controller.adapter.name + ')');
            repaint();
        })().catch((e) => { log.error('exhaust start', e); }).then(() => { up = true; });
        return started;
    }

    settings.onChange((key) => {
        if (key === 'arm' && armed() && !started) { start(); return; }
        if (go && ['arm', 'tuner'].indexOf(key) >= 0) go();     // changed by hand during the start's wait: no more wait
        if (!started || ['arm', 'tuner', 'hold', 'closeLimit', 'openAtStart', 'driveLink'].indexOf(key) < 0) return;
        Promise.resolve(REFRESH_KEYS.indexOf(key) >= 0 ? controller.refresh() : key === 'tuner' && controller.repick())
            .then(() => auto.settingsChanged(key))
            .then(repaint).catch((e) => log.error('exhaust settings', e));
    });
    if (armed()) start(true);

    return {
        controller, auto, start,
        armed,
        get started() { return !!started; },
        get panicked() { return panicked; },
        /** Open / Close / OEM / Drive mode, as Engine Config's buttons (auto.js decides, the controller sends). */
        press(mode) {
            if (panicked && mode !== 'OEM') return Promise.resolve(null);
            if (go) go();                   // the engine unit looked for now, not after the start's wait
            // pressed while the engine unit is still being looked for: sent once it is found (not to the simulator)
            const p = (started && !up ? started : Promise.resolve()).then(() => auto.press(mode));
            repaint();
            return p.then(repaint).catch((e) => log.error('exhaust press', e));
        },
        /** The page's switch: Armed after its confirm press; Disarmed hands the flap back to the car first. */
        async setArmed(on) {
            if (go) go();
            if (on) { settings.set('arm', 'on'); return start(); }
            // the flap handed back to the car while still armed (Drive mode, if chosen, is kept for the next arm)
            if (started && controller.armedSetting) {
                try { await controller.setMode('OEM'); } catch (e) { log.error('exhaust hand back', e); }
            }
            settings.set('arm', 'off');
            repaint();
            return null;
        },
        /** What the page shows. */
        view() {
            const v = controller.view();
            v.armed = armed();
            v.selected = panicked ? 'OEM' : auto.selected();
            v.desired = auto.desired;
            v.note = auto.note();
            v.panicked = panicked;
            const f = flapNow(controller.state);
            v.flap = v.simulated ? v.confirmed : f.flap;
            v.flapBy = v.simulated ? 'sim' : f.by;
            return v;
        },
    };
}

module.exports = { exhaust, flapNow, FES, RPM_STALE_MS, AT_START_MS, READBACK_MS };
