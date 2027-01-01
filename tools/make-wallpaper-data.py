"""Turn the darkened car wallpaper into a runtime data module for the app.
Outputs wallpaper_data.js: { w, h, b64 } where b64 is zlib-deflated straight RGBA
(opaque, so == premultiplied). Node's zlib.inflateSync reads it on the head unit.
Usage: python3 -I make_wall_data.py <wallpaper_full.png> <out_wallpaper_data.js>
"""
import sys, zlib, base64
from PIL import Image

src, out = sys.argv[1], sys.argv[2]
W, H = 720, 234                      # 3.077:1, matches the 1600x520 page; <=1024 side for the renderer

im = Image.open(src).convert("RGBA").resize((W, H), Image.LANCZOS)
rgba = im.tobytes()                  # straight RGBA, row-major, top-down
assert len(rgba) == W * H * 4
b64 = base64.b64encode(zlib.compress(rgba, 9)).decode("ascii")

with open(out, "w") as f:
    f.write("'use strict';\n")
    f.write("// Home wallpaper: zlib-deflated straight RGBA (opaque), base64.\n")
    f.write("// Inflated at runtime (no PNG decoder needed on the head unit's Node 8).\n")
    f.write("module.exports = { w: %d, h: %d, b64: '%s' };\n" % (W, H, b64))
print("wrote %s  (raw %d KB, deflated+b64 %d KB)" % (out, W*H*4//1024, len(b64)//1024))
