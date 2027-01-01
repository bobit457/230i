"""Make the home wallpaper from a photo: cover-crop it to the 1600x520 page ratio (3.077:1), full width.
Usage: python3 -I tools/make-wallpaper.py <photo.jpg> <out.png> [crop position 0..1, default 0.5]
"""
import sys
from PIL import Image
src, out = sys.argv[1], sys.argv[2]
W, H = 2880, 936           # 3.077:1 like the 1600x520 page
im = Image.open(src).convert("RGB")
sw, sh = im.size
band = round(sw * H / W)
top = max(0, min(sh - band, round((sh - band) * float(sys.argv[3]) if len(sys.argv) > 3 else (sh - band) / 2)))
full = im.crop((0, top, sw, top + band)).resize((W, H), Image.LANCZOS)
# (the header gets its own dark panel in the app, so the photo stays as it is)
full.save(out)
print(out, full.size, "crop top", top)
