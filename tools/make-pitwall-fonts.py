#!/usr/bin/env python3
"""Bake the Pit Wall look's glyph atlases (the inside screens' Barlow Semi Condensed) in the kit's font format
(kit/tools/bake_fonts.py's: {"family", "source", "sizes": [{size, ascent, descent, atlasW, atlasH, alpha, glyphs}]}),
into apps/m230i_cabin/pitwall/. The build packs that folder into pitwall.pack (kit/runtime/pack.js); mc_pitwall.js
hands the atlases to the kit's fonts (kit/runtime/fonts.js provide).

Barlow Semi Condensed, SIL OFL 1.1 (https://github.com/google/fonts/tree/main/ofl/barlowsemicondensed, licence in
apps/m230i_cabin/pitwall/OFL-Barlow.txt).

  FONTDIR=/path/to/ttfs python3 tools/make-pitwall-fonts.py
"""
import base64, json, os, zlib
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'apps', 'm230i_cabin', 'pitwall')
FONTDIR = os.environ.get('FONTDIR', '.')

# the same characters as the kit's own atlases
TEXT = ''.join(chr(c) for c in range(32, 127)) + '°μ│·–—…×±²³€↑↓→←✓✕'
DIGITS = '0123456789.,:-+%°/ ' + 'kmhKMHrpmbarpsiVNCFgsxµRPDSWLOT'
GEAR = '0123456789NRPDSM-'

FAMILIES = {
    'pw_label': ('BarlowSemiCondensed-Regular.ttf', [(18, TEXT), (24, TEXT), (32, TEXT), (44, TEXT)]),
    'pw_bold':  ('BarlowSemiCondensed-SemiBold.ttf', [(24, TEXT), (32, TEXT), (44, TEXT), (64, TEXT)]),
    'pw_num':   ('BarlowSemiCondensed-Medium.ttf', [(40, TEXT), (64, DIGITS), (96, DIGITS), (170, DIGITS)]),
    'pw_gear':  ('BarlowSemiCondensed-SemiBold.ttf', [(230, GEAR)]),   # the Drive gear: 200 on the page, x1.12 on iDrive 8
}


def bake(fname, size, charset):
    font = ImageFont.truetype(os.path.join(FONTDIR, fname), size)
    ascent, descent = font.getmetrics()
    imgs = []
    for ch in dict.fromkeys(charset):
        try:
            bbox = font.getbbox(ch, anchor='ls')
        except Exception:
            continue
        w, h = max(0, bbox[2] - bbox[0]), max(0, bbox[3] - bbox[1])
        im = None
        if w and h:
            im = Image.new('L', (w, h), 0)
            ImageDraw.Draw(im).text((-bbox[0], -bbox[1]), ch, font=font, fill=255, anchor='ls')
        imgs.append((ch, im, bbox, font.getlength(ch)))
    W, x, y, rowh, place = 1024, 0, 0, 0, {}
    for ch, im, bbox, adv in imgs:
        if im is None:
            place[ch] = (0, 0, 0, 0)
            continue
        if x + im.width > W:
            x, y, rowh = 0, y + rowh + 1, 0
        place[ch] = (x, y, im.width, im.height)
        x += im.width + 1
        rowh = max(rowh, im.height)
    H = y + rowh + 1
    atlas, glyphs = Image.new('L', (W, H), 0), {}
    for ch, im, bbox, adv in imgs:
        px, py, pw, ph = place[ch]
        if im is not None:
            atlas.paste(im, (px, py))
        glyphs[ord(ch)] = [px, py, pw, ph, bbox[0], bbox[1], round(adv, 2)]
    return {'size': size, 'ascent': ascent, 'descent': descent, 'atlasW': W, 'atlasH': H,
            'alpha': base64.b64encode(zlib.compress(atlas.tobytes(), 9)).decode(), 'glyphs': glyphs}


def main():
    os.makedirs(OUT, exist_ok=True)
    for fam, (fname, sizes) in FAMILIES.items():
        data = {'family': fam, 'source': fname, 'sizes': [bake(fname, s, cs) for s, cs in sizes]}
        p = os.path.join(OUT, fam + '.json')
        json.dump(data, open(p, 'w', encoding='utf-8', newline='\n'), separators=(',', ':'))
        print(fam, [(s['size'], s['atlasH']) for s in data['sizes']], os.path.getsize(p) // 1024, 'KiB')


if __name__ == '__main__':
    main()
