'use strict';
/**
 * mc_carsays.js - the turn signals, the doors and day / night as the car sends them: Ambient config's own parsers
 * (cauliflowermossgrape/idrive7-apps apps/ambient_config/main.js, MIT), copied unchanged.
 */
const TURN = { DAUERBLINKEN_LINKS: 'left', TIPPBLINKEN_LINKS: 'left', DAUERBLINKEN_RECHTS: 'right', TIPPBLINKEN_RECHTS: 'right',
    WARNBLINKEN_MANUELL: 'both', CRASH_BLINKEN: 'both', AUFFAHRWARNBLINKEN: 'both', WARNBLINKEN_NACH_GEFAHRENBREMSUNG: 'both',
    FAS_WARNBLINKEN_AUSPRAEGUNG_1: 'both', FAS_WARNBLINKEN_AUSPRAEGUNG_2: 'both', FAS_WARNBLINKEN_AUSPRAEGUNG_3: 'both',
    FAS_RICHTUNGSBLINKEN_LOWPRIO_LINKS: 'left', FAS_RICHTUNGSBLINKEN_MIDPRIO_LINKS: 'left', FAS_RICHTUNGSBLINKEN_HIGHPRIO_LINKS: 'left',
    FAS_RICHTUNGSBLINKEN_LOWPRIO_RECHTS: 'right', FAS_RICHTUNGSBLINKEN_MIDPRIO_RECHTS: 'right', FAS_RICHTUNGSBLINKEN_HIGHPRIO_RECHTS: 'right' };
const TURN_NO = { 1: 'both', 6: 'both', 7: 'left', 8: 'right', 9: 'left', 10: 'right', 12: 'both', 13: 'both', 16: 'both', 18: 'left', 19: 'right',
    20: 'left', 21: 'right', 22: 'left', 23: 'right', 24: 'both', 25: 'both' };
/* A name the catalog doesn't have: some head units give these names shortened (#330, a G80 on iDrive 8: "RECHTS",
 * "DAUERBLINKEN", "WARNBLINKEN", "BLINKEN"): the hazards by WARN / CRASH, the side from the stalk's own field
 * (controlIndicateDirection: TIPP_ / DAUER_BLINKEN_LINKS_EIN 1 / 3, ..._RECHTS_EIN 2 / 4, BEIDSEITIGES_BLINKEN_EIN 8),
 * else from the name; BLINKEN (BLINKEN_AUS), the lock and alarm flashes and the rest are none. */
const CONTROL_NO = { 1: 'left', 3: 'left', 2: 'right', 4: 'right', 8: 'both' };
const sideOf = (s) => (/BEIDSEITIG/.test(s) ? 'both' : /RECH/.test(s) ? 'right' : /(^|_)LINK/.test(s) ? 'left' : null);   // (BLINKEN has LINK in it)
function turnByName(v, x) {
    // (off, and the lock, alarm, announcement and reversing flashes: none)
    if (typeof x !== 'string' || /AUS$|^BLINKEN$|ANKUEND|QUITT|DWA|REVERS|UEBERFALL/.test(x)) return null;
    if (/WARN|CRASH/.test(x)) return 'both';
    const c = v && typeof v === 'object' ? v.controlIndicateDirection : undefined;
    const byStalk = typeof c === 'number' ? CONTROL_NO[c] || null : typeof c === 'string' ? sideOf(c) : null;
    return byStalk || (/BLINKEN|RECH|LINK/.test(x) ? sideOf(x) : null);
}
const turnOf = (v) => { const x = v && typeof v === 'object' ? v.activeFunctionIndicateDirection : v; return (typeof x === 'number' ? TURN_NO[x] : TURN[x]) || turnByName(v, x); };
/* The doors (DoorsWindowsRoofMirrors.CentralLockingSystemAndPanelStatus): each door's switch, open = 1 or ..._OFFEN. */
const DOOR_FIELDS = { statusDoorSwitchDRD: 'driver front', statusDoorSwitchPSD: 'passenger front', statusDoorSwitchDRDR: 'driver rear',
    statusDoorSwitchPSDR: 'passenger rear' };
const doorsOf = (v) => Object.keys(DOOR_FIELDS).filter((k) => v && (v[k] === 1 || /_OFFEN$/.test(String(v[k])))).map((k) => DOOR_FIELDS[k]);
const DAY_NIGHT = { KEINE_AENDERUNG: 0, TAG: 1, NACHT: 2, SIGNAL_UNGUELTIG: 3 };

module.exports = { turnOf, doorsOf, DAY_NIGHT, TURN, TURN_NO, DOOR_FIELDS };
