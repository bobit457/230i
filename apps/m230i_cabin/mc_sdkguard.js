'use strict';
/**
 * mc_sdkguard.js - two places where BMW's SDK (oap-sdk) fails on this head unit by itself, whatever the app does:
 *
 *   - At the start its vehicle data (VehicleDataImpl) can't build proxies for BMW services a home-made app doesn't get
 *     (telephone, positioning, vehicle model ...: "Failed to build proxy"). CurrentVehicleUnits is built on it and then
 *     rejects ("initVehicleDataProxy failed due to TypeError: Cannot read property 'subscribe' of undefined"), a promise
 *     nobody catches: "OnlineApp::process#unhandledRejection UNHANDLED REJECTION". Which step fails first changes with
 *     the signals the app declares, so this catches the rejection, not one step.
 *   - At shutdown OnlineApp unsubscribes vehicleData.pwfStatus, which never got a proxy ("Attribute or proxy not
 *     initialized"): there is nothing to undo.
 *
 * 230i doesn't use the car's units: it has its own Units setting (US unless set to metric). So the car's units are not
 * needed, and their failure becomes one line in the log:
 *   "car data: BMW's vehicle data is not available to this app (units, pwfStatus): 230i uses its own Units setting"
 *
 *   guard(log, opts) -> { units: n, unsubscribe: n } how many SDK classes were guarded. Never throws.
 *     1. an unhandled rejection whose error names the SDK's vehicle data (CurrentVehicleUnits, VehicleData, pwfStatus,
 *        initVehicleDataProxy): that one line, once, and not passed on. Every other rejection goes on as before.
 *     2. every SDK class with initVehicleDataProxy: its failure caught where it starts (the same line).
 *     3. the SDK's Attribute unsubscribe() on an attribute that never got a proxy: nothing thrown or rejected.
 *   opts.modules: the SDK's module exports to look in (tests); else every loaded module under oap-sdk.
 *   opts.process: the process to guard (tests).
 */
const path = require('path');

const VEHICLE_DATA = /CurrentVehicleUnits|VehicleData|pwfStatus|initVehicleDataProxy/;
const NOT_INITIALIZED = /not initiali[sz]ed/i;
const LINE = 'car data: BMW\'s vehicle data is not available to this app (units, pwfStatus): 230i uses its own Units setting';
const text = (e) => { try { return String((e && (e.stack || e.message)) || e); } catch (x) { return ''; } };
const MARK = '__m230iGuarded';

/** The SDK's loaded modules' exports. */
function sdkModules() {
    const out = [], sep = path.sep;
    try {
        Object.keys(require.cache).forEach((f) => {
            if (f.indexOf(sep + 'oap-sdk' + sep) >= 0 && require.cache[f]) out.push(require.cache[f].exports);
        });
    } catch (e) { /* none */ }
    return out;
}

/** The classes (functions with a prototype) among the exports, one level into exported objects. */
function classes(mods) {
    const seen = [], out = [];
    const add = (v) => { if (typeof v === 'function' && v.prototype && seen.indexOf(v) < 0) { seen.push(v); out.push(v); } };
    (mods || []).forEach((m) => {
        add(m);
        if (m && (typeof m === 'object' || typeof m === 'function')) {
            let keys = [];
            try { keys = Object.keys(m); } catch (e) { keys = []; }
            keys.forEach((k) => { try { add(m[k]); } catch (e) { /* a getter that throws */ } });
        }
    });
    return out;
}

function guard(log, opts) {
    const o = opts || {}, proc = o.process || process, found = { units: 0, unsubscribe: 0 };
    let said = false;
    const quiet = () => { if (said) return; said = true; try { log.info(LINE); } catch (e) { /* the log never stops the app */ } };
    try {
        // 1. the rejection nobody catches, whichever step of the vehicle data it came from
        if (!proc[MARK]) {
            const emit = proc.emit;
            proc.emit = function (ev, reason) {
                if (ev === 'unhandledRejection' && VEHICLE_DATA.test(text(reason))) { quiet(); return true; }
                return emit.apply(this, arguments);
            };
            proc[MARK] = true;
        }
        classes(o.modules || sdkModules()).forEach((C) => {
            const p = C.prototype;
            // 2. the units' proxy: caught where it starts
            if (typeof p.initVehicleDataProxy === 'function' && !p.initVehicleDataProxy[MARK]) {
                const init = p.initVehicleDataProxy;
                const wrapped = function () {
                    let r;
                    try { r = init.apply(this, arguments); } catch (e) { quiet(); return undefined; }
                    return r && typeof r.then === 'function' ? r.then(undefined, () => { quiet(); return undefined; }) : r;
                };
                wrapped[MARK] = true;
                p.initVehicleDataProxy = wrapped;
                found.units++;
            }
            // 3. an Attribute's unsubscribe with no proxy: nothing to undo
            if (/Attribute/.test(C.name || '') && typeof p.unsubscribe === 'function' && !p.unsubscribe[MARK]) {
                const unsub = p.unsubscribe;
                const wrapped = function () {
                    let r;
                    try { r = unsub.apply(this, arguments); } catch (e) { if (NOT_INITIALIZED.test(text(e))) return undefined; throw e; }
                    return r && typeof r.then === 'function' ? r.then(undefined, (e) => { if (NOT_INITIALIZED.test(text(e))) return undefined; throw e; }) : r;
                };
                wrapped[MARK] = true;
                p.unsubscribe = wrapped;
                found.unsubscribe++;
            }
        });
    } catch (e) { /* a guard only: the app starts without it */ }
    return found;
}

module.exports = { guard, LINE, VEHICLE_DATA };
