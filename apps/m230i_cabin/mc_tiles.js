'use strict';
/**
 * mc_tiles.js - the Home tiles' pictures (Bo's own art, tools/make-home-tiles.py) as renderer pictures.
 *
 * Each home-tile-<name>.pics is zlib-deflated premultiplied RGBA (what makePicture wants), SIZE x SIZE, with its corners
 * already rounded (see-through outside them), so it is drawn with no rounding of the renderer's own. A file is read and inflated only when the renderer needs that picture, and the bytes are let go
 * again after the upload: the pictures cost no memory in the app while they sit on the screen.
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { makePicture } = require('./kit/record');

const SIZE = 448;
const NAMES = ['lights', 'drive', 'modes', 'car', 'trips', 'exhaust'];
const file = (name) => path.join(__dirname, 'home-tile-' + name + '.pics');

function bytes(name) {
    const b = zlib.inflateSync(fs.readFileSync(file(name)));
    if (b.length !== SIZE * SIZE * 4) throw new Error('home-tile-' + name + '.pics: ' + b.length + ' bytes, not ' + SIZE * SIZE * 4);
    return b;
}

/** { lights, drive, modes, car, trips, exhaust }: a picture for each tile whose file is there (created once). */
let pics = null;
function pictures() {
    if (!pics) {
        pics = {};
        NAMES.forEach((name) => { if (fs.existsSync(file(name))) pics[name] = makePicture(SIZE, SIZE, () => bytes(name)); });
    }
    return pics;
}

// (1.1.15) Home's emblem beside the 230i title: Bo's car drawing and its badge, no background
// (tools/make-home-emblem.py), EW x EH, drawn only when its file is there
const EW = 292, EH = 120;
const EMBLEM = path.join(__dirname, 'home-emblem.pics');
let emb;
function emblem() {
    if (emb === undefined) {
        emb = fs.existsSync(EMBLEM) ? makePicture(EW, EH, () => {
            const b = zlib.inflateSync(fs.readFileSync(EMBLEM));
            if (b.length !== EW * EH * 4) throw new Error('home-emblem.pics: ' + b.length + ' bytes, not ' + EW * EH * 4);
            return b;
        }) : null;
    }
    return emb;
}

module.exports = { pictures, bytes, emblem, NAMES, SIZE, EW, EH };
