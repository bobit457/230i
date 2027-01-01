'use strict';
/**
 * wallpaper.js - the Home page wallpaper (the M logo) as a renderer picture.
 *
 * The photo ships as zlib-deflated straight RGBA (wallpaper_data.js) and is inflated
 * the first time it is drawn, so the head unit's Node 8 needs no PNG decoder. The
 * bytes are opaque, so straight RGBA already is the premultiplied RGBA makePicture wants.
 * To use your own photo, replace wallpaper_data.js (see tools/make-wallpaper.py).
 */
const zlib = require('zlib');
const { makePicture } = require('./kit/record');
const D = require('./wallpaper_data');

let pic = null;

/** The wallpaper picture (created once; its bytes inflate lazily when the renderer needs them). */
function picture() {
    if (!pic) {
        pic = makePicture(D.w, D.h, function () { return zlib.inflateSync(Buffer.from(D.b64, 'base64')); });
    }
    return pic;
}

// the colour at the picture's edges (the M logo's grey), for the screen beside it where that is wider (main.js Home);
// tests/test_screens.js checks it against the picture's own edges
const edge = '#c4c4c4';

module.exports = { picture: picture, size: { w: D.w, h: D.h }, edge: edge };
