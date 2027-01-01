'use strict';
/**
 * mc_units.js - 230i's units: US (mph, °F, miles) or metric (km/h, °C, km). Pure, Node 8.
 *
 *   U.speed(kmh, units) -> number in the unit, or null     U.speedUnit(units) -> 'mph' | 'km/h'
 *   U.temp(c, units)    -> number, or null                 U.tempUnit(units)  -> '°F' | '°C'
 *   U.dist(km, units)   -> number, or null                 U.distUnit(units)  -> 'mi' | 'km'
 *   U.clock(ms)         -> 'h:mm' or 'm:ss'
 */
const KM_PER_MI = 1.609344;
const ok = (x) => typeof x === 'number' && isFinite(x);
const us = (units) => units !== 'metric';

function speed(kmh, units) { return ok(kmh) ? (us(units) ? kmh / KM_PER_MI : kmh) : null; }
function temp(c, units) { return ok(c) ? (us(units) ? c * 9 / 5 + 32 : c) : null; }
function dist(km, units) { return ok(km) ? (us(units) ? km / KM_PER_MI : km) : null; }
const speedUnit = (units) => (us(units) ? 'mph' : 'km/h');
const tempUnit = (units) => (us(units) ? '°F' : '°C');
const distUnit = (units) => (us(units) ? 'mi' : 'km');

/** A duration: under an hour m:ss, else h:mm. */
function clock(ms) {
    if (!ok(ms) || ms < 0) return '--';
    const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
    const two = (n) => (n < 10 ? '0' : '') + n;
    return h ? h + ':' + two(m) : m + ':' + two(r);
}

module.exports = { KM_PER_MI, speed, temp, dist, speedUnit, tempUnit, distUnit, clock };
