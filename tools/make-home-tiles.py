"""Turn the Home tile pictures into the app's tile files.

For each tile name (lights, drive, modes, car, trips, exhaust; or only the names given after the folder) it reads <src dir>/<name>.jpg (or .jpeg / .png), keeps the
middle 90 % of the square, and writes
  assets/home-tiles/<name>.jpg             the source, 1024 px (to make the tiles again)
  apps/m230i_cabin/home-tile-<name>.pics   zlib-deflated premultiplied RGBA, SIZE x SIZE, its corners rounded
                                           (see-through outside), so the renderer needs no rounding of its own
The app reads a .pics file only when the renderer needs that tile (mc_tiles.js), so it costs no memory until then.
Usage: python3 -I tools/make-home-tiles.py <src dir> [name ...]
"""
import os, sys, zlib
from PIL import Image, ImageDraw

NAMES = ['lights', 'drive', 'modes', 'car', 'trips', 'exhaust']
SIZE = 448                    # drawn 276 px on the 1600 x 520 page, about 500 screen pixels on iDrive 8
KEEP = 0.90                   # the middle of the square: the pictures' dark margins cut down
ROUND = 0.12                  # the corner radius, of the side (main.js draws the blue edge to match)
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')

src = sys.argv[1]
for name in (sys.argv[2:] or NAMES):
    assert name in NAMES, name
    path = next(os.path.join(src, name + e) for e in ('.jpg', '.jpeg', '.png') if os.path.exists(os.path.join(src, name + e)))
    im = Image.open(path).convert('RGB')
    s = min(im.size); im = im.crop(((im.width - s) // 2, (im.height - s) // 2, (im.width + s) // 2, (im.height + s) // 2))
    k = int(s * (1 - KEEP) / 2); im = im.crop((k, k, s - k, s - k))
    im.resize((1024, 1024), Image.LANCZOS).save(os.path.join(ROOT, 'assets', 'home-tiles', name + '.jpg'), quality=90)
    # rounded corners, smoothed: the mask drawn 4x larger and scaled down, then the colours premultiplied by it
    big = Image.new('L', (SIZE * 4, SIZE * 4), 0)
    ImageDraw.Draw(big).rounded_rectangle((0, 0, SIZE * 4 - 1, SIZE * 4 - 1), radius=int(SIZE * 4 * ROUND), fill=255)
    mask = big.resize((SIZE, SIZE), Image.LANCZOS)
    rgb = im.resize((SIZE, SIZE), Image.LANCZOS)
    black = Image.new('RGB', (SIZE, SIZE), (0, 0, 0))
    pre = Image.composite(rgb, black, mask)                 # == rgb * alpha, rounded to the byte
    pre.putalpha(mask)
    rgba = pre.tobytes()
    assert len(rgba) == SIZE * SIZE * 4
    out = os.path.join(ROOT, 'apps', 'm230i_cabin', 'home-tile-' + name + '.pics')
    with open(out, 'wb') as f: f.write(zlib.compress(rgba, 9))
    print('%-7s %s -> %s (%d KB)' % (name, os.path.basename(path), os.path.basename(out), os.path.getsize(out) // 1024))
