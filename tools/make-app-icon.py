"""Make the app's icon (the MGU Store photo and the car's app-list icon) from the Home Car tile's picture, with its
word CAR swapped for 230i in the same cream and gold lettering (Bo's ask).

Reads assets/home-tiles/car.jpg (1024 px), paints the word CAR out, letters 230i in its place and writes
  assets/app-icon/icon-230i.png     1024 px, the same corners as the Home tile (see-through outside them)
  apps/m230i_cabin/icon.png         140 x 140 (the build copies it as the app's icon; under 128 KiB)
Usage: python3 -I tools/make-app-icon.py         Needs numpy, Pillow, opencv-python (inpaint) and the Inter font.
"""
import os, sys
import numpy as np
import cv2
from PIL import Image, ImageDraw, ImageFont, ImageFilter

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
SRC = os.path.join(ROOT, 'assets', 'home-tiles', 'car.jpg')
FONT = os.environ.get('ICON_FONT', '/usr/share/fonts/opentype/inter/Inter-BlackItalic.otf')
WORD = '230i'
BOX = (345, 782, 685, 918)          # where CAR and its glow are on the 1024 px picture
CX, TOP, CAP = 513, 802, 100        # CAR's middle, its top and its letter height
ROUND = 0.12                        # the Home tile's corner radius, of the side

im = Image.open(SRC).convert('RGB')
a = np.array(im)
# 1. CAR painted out: its letters, their outline and glow (bright or gold pixels in its box), filled from around them
x0, y0, x1, y1 = BOX
hsv = cv2.cvtColor(a, cv2.COLOR_RGB2HSV)
lum = a.mean(axis=2)
m = np.zeros(a.shape[:2], np.uint8)
sub = (lum[y0:y1, x0:x1] > 70) | ((hsv[y0:y1, x0:x1, 0] > 12) & (hsv[y0:y1, x0:x1, 0] < 40) & (hsv[y0:y1, x0:x1, 1] > 60) & (lum[y0:y1, x0:x1] > 45))
m[y0:y1, x0:x1] = sub.astype(np.uint8) * 255
m = cv2.dilate(m, np.ones((9, 9), np.uint8))
m[:, :x0] = 0; m[:, x1:] = 0; m[:y0] = 0; m[y1:] = 0
clean = cv2.inpaint(a, m, 9, cv2.INPAINT_TELEA)
base = Image.fromarray(clean)

# 2. 230i lettered as CAR was: cream to pale gold fill, a gold edge, a warm glow (drawn 4x larger, then scaled down)
S = 4
W, H = im.size
font = ImageFont.truetype(FONT, 100 * S)
digit = -font.getbbox('2', anchor='ls')[1]                 # a digit's height at that size
size = int(round(100 * S * CAP * S / digit))               # the digits as tall as CAR's letters
font = ImageFont.truetype(FONT, size)
l, t, r, b = font.getbbox(WORD, anchor='ls')
tw = r - l
# as wide as CAR at most
if tw > 312 * S:
    size = int(size * 312 * S / tw); font = ImageFont.truetype(FONT, size); l, t, r, b = font.getbbox(WORD, anchor='ls'); tw = r - l
ox = CX * S - (l + tw / 2)
base_y = (TOP + CAP) * S
mask = Image.new('L', (W * S, H * S), 0)
ImageDraw.Draw(mask).text((ox, base_y), WORD, font=font, fill=255, anchor='ls')
edge = mask.filter(ImageFilter.MaxFilter(4 * S + 1))
glow = edge.filter(ImageFilter.MaxFilter(3 * S + 1)).filter(ImageFilter.GaussianBlur(9 * S))
ys = np.linspace(0, 1, H * S)[:, None]
def vgrad(top, bottom):
    t = np.clip((ys * H - TOP) / CAP, 0, 1)
    c = np.array(top)[None, None, :] * (1 - t[..., None]) + np.array(bottom)[None, None, :] * t[..., None]
    return np.broadcast_to(c, (H * S, W * S, 3)).astype(np.uint8)
big = base.resize((W * S, H * S), Image.BICUBIC).convert('RGBA')
def layer(rgb, alpha, k=1.0):
    al = (np.array(alpha).astype(np.float32) * k).clip(0, 255).astype(np.uint8)
    return Image.fromarray(np.dstack([rgb, al]), 'RGBA')
big.alpha_composite(layer(np.full((H * S, W * S, 3), (255, 196, 70), np.uint8), glow, 0.75))
big.alpha_composite(layer(vgrad((246, 204, 96), (214, 150, 44)), edge))
big.alpha_composite(layer(vgrad((255, 252, 228), (255, 232, 160)), mask))
art = big.resize((W, H), Image.LANCZOS).convert('RGB')

# 3. the tile's rounded corners, see-through outside
def rounded(img, n):
    img = img.resize((n, n), Image.LANCZOS)
    mk = Image.new('L', (n * 4, n * 4), 0)
    ImageDraw.Draw(mk).rounded_rectangle((0, 0, n * 4 - 1, n * 4 - 1), radius=int(n * 4 * ROUND), fill=255)
    out = img.convert('RGBA'); out.putalpha(mk.resize((n, n), Image.LANCZOS))
    return out
os.makedirs(os.path.join(ROOT, 'assets', 'app-icon'), exist_ok=True)
rounded(art, 1024).save(os.path.join(ROOT, 'assets', 'app-icon', 'icon-230i.png'))
ic = os.path.join(ROOT, 'apps', 'm230i_cabin', 'icon.png')
rounded(art, 140).save(ic, optimize=True)
print('icon: %s -> icon.png 140 x 140 (%d KB), assets/app-icon/icon-230i.png' % (os.path.basename(SRC), os.path.getsize(ic) // 1024))
