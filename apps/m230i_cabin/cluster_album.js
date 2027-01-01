'use strict';
// Development-only integration for M Cabin. No service or vehicle write.
// Existing MGU App Kit build.py ships .pics assets unchanged.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const {start, ROOM} = require('./cluster_photo_widget');
const COUNT=11; // original three plus eight credited Motorsport photos
function frames(directory) {
    const dir=directory || __dirname;
    return {length:COUNT,frame(i) {
        if (!Number.isInteger(i)||i<0||i>=COUNT) throw new Error('Invalid frame index');
        const name='cluster-photo-'+('0'+i).slice(-2)+'.pics';
        const b=zlib.inflateSync(fs.readFileSync(path.join(dir,name)));
        if(b.length!==ROOM.w*ROOM.h*4) throw new Error('Invalid frame bytes');
        return b;
    }};
}
// Integrator must supply live, independently timestamped speed and selector readings.
// No demo, guessed gear, generic lastCar time, or stale/unknown state may enable photos.
function stationary(s, now) {
    if (!s || s.demo!==false || s.available!==true || s.stage!=='P' || s.speed!==0) return false;
    return [s.speedAt,s.stageAt].every(t=>Number.isFinite(t)&&t<=now&&now-t<=1500);
}
function startClusterAlbum(options) {
    if (!options || typeof options.readStationaryState!=='function') throw new Error('Verified stationary state required');
    const now=options.clock ? options.clock.now : Date.now;
    return start({
        socket:options.socket,client:options.client,clock:options.clock,onStopped:options.onStopped,onReady:options.onReady,onDiagnostic:options.onDiagnostic,
        intervalSeconds:options.intervalSeconds===undefined?15:options.intervalSeconds,
        album:frames(options.directory),
        isParked:()=>stationary(options.readStationaryState(),now())
    });
}
module.exports={frames,stationary,startClusterAlbum};

