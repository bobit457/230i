"""Turn Bo's car drawing (the car side on and its 230i badge, on white) into Home's emblem, the picture beside the
230i title (in place of the blue-to-red square).

It takes the white background away (the white reached from the picture's edges, and the white between the badge's
letters), keeps the car and the badge, and writes
  apps/m230i_cabin/home-emblem.pics   zlib-deflated premultiplied RGBA, EW x EH (mc_tiles.js reads it)
The badge stays black chrome as drawn (Bo's choice), or silver with BADGE = 'silver'.
Usage: python3 -I tools/make-home-emblem.py [<drawing>] [black|silver]     (default: assets/home-emblem/car-230i.png)
Needs numpy, scipy and Pillow.
"""
import os, sys, zlib
import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
SRC = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'assets', 'home-emblem', 'car-230i.png')
BADGE = sys.argv[2] if len(sys.argv) > 2 else 'black'
EW, EH = 292, 120             # drawn 206 x 84 on the 1600 x 520 page: about the screen's own pixels on iDrive 8

a = np.array(Image.open(SRC).convert('RGB')).astype(np.float32)
H, W, _ = a.shape
mn = a.min(axis=2)
near = mn >= 232
lab, _ = ndimage.label(near)
edge = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}
bg = np.isin(lab, list(edge))
# the badge: the band of rows under the car (the first empty row under it)
rows = (~near).any(axis=1)
r = np.where(rows)[0]
gap = np.where(np.diff(r) > 5)[0]
badge_y0 = int(r[gap[0] + 1]) if len(gap) else H
bg[badge_y0:, :] |= near[badge_y0:, :]
alpha = np.ones((H, W), np.float32)
alpha[bg] = 0
rim = ndimage.binary_dilation(bg, iterations=2) & ~bg          # a soft edge: how far from white the pixel is
alpha[rim] = np.clip((255 - mn[rim]) / 55, 0, 1)
A = alpha[..., None]
C = np.clip(np.where(A > 0.02, (a - (1 - A) * 255) / np.maximum(A, 0.02), 0), 0, 255)   # the white taken out of the edge
if BADGE == 'silver':
    lum = C[badge_y0:].mean(axis=2, keepdims=True)
    C[badge_y0:] = np.clip(246 - 0.72 * lum, 0, 255).repeat(3, axis=2) * np.array([1, 1, 1.02])
ys, xs = np.where(alpha > 0.02)
x0, y0, x1, y1 = xs.min(), ys.min(), xs.max() + 1, ys.max() + 1
rgba = Image.fromarray(np.dstack([C, alpha * 255]).astype(np.uint8), 'RGBA').crop((x0, y0, x1, y1))
# fitted in EW x EH, in the middle, premultiplied
k = min(EW / rgba.width, EH / rgba.height)
sm = rgba.resize((max(1, round(rgba.width * k)), max(1, round(rgba.height * k))), Image.LANCZOS)
canvas = Image.new('RGBA', (EW, EH), (0, 0, 0, 0))
canvas.paste(sm, ((EW - sm.width) // 2, (EH - sm.height) // 2))
p = np.array(canvas).astype(np.float32)
p[..., :3] = p[..., :3] * p[..., 3:] / 255
out = os.path.join(ROOT, 'apps', 'm230i_cabin', 'home-emblem.pics')
data = np.round(p).astype(np.uint8).tobytes()
assert len(data) == EW * EH * 4
with open(out, 'wb') as f: f.write(zlib.compress(data, 9))
print('emblem %s (%s badge) -> %s, %d x %d (%d KB)' % (os.path.basename(SRC), BADGE, os.path.basename(out), EW, EH, os.path.getsize(out) // 1024))
