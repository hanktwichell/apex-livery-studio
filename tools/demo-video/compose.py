#!/usr/bin/env python3
"""Turns a recorded timeline (frames.json) into the finished MP4.

Each timeline entry names a captured 4K frame of the app and where the mouse was (in CSS pixels).
The pointer is drawn here at that position, because screenshots of the app never include the
system pointer. Optional step captions follow the style of the earlier demo.

usage: compose.py <timeline.json> <out.mp4> [--captions] [--scale 1] [--from N --to M]
"""
import json, subprocess, sys, argparse, math
from functools import lru_cache
from PIL import Image, ImageDraw, ImageFont

ap = argparse.ArgumentParser()
ap.add_argument('timeline'); ap.add_argument('out')
ap.add_argument('--captions', action='store_true')
ap.add_argument('--width', type=int, default=3840)
ap.add_argument('--fps', type=int, default=60)
ap.add_argument('--crf', type=int, default=16)
ap.add_argument('--start', type=int, default=0); ap.add_argument('--end', type=int, default=-1)
ap.add_argument('--font', default='/home/user/apex-livery-studio/src/renderer/src/assets/fonts/SairaCondensed-Black.ttf')
ap.add_argument('--ui-font', default='')
a = ap.parse_args()

tl = json.load(open(a.timeline))
frames = tl['frames'][a.start: None if a.end < 0 else a.end]
W, H = 3840, 2160
K = W / 1920  # CSS px to image px

def make_pointer(scale):
    # A plain arrow pointer: white with a dark outline and a soft shadow.
    s = scale * 1.15
    pts = [(0, 0), (0, 17), (4.2, 13.2), (7.2, 20), (9.9, 18.8), (7, 12.2), (12.4, 12.2)]
    pts = [(x * s + 3 * s, y * s + 3 * s) for x, y in pts]
    size = (int(22 * s), int(28 * s))
    shadow = Image.new('RGBA', size, (0, 0, 0, 0))
    ImageDraw.Draw(shadow).polygon([(x + 1.2 * s, y + 1.6 * s) for x, y in pts], fill=(0, 0, 0, 90))
    from PIL import ImageFilter
    shadow = shadow.filter(ImageFilter.GaussianBlur(1.2 * s))
    img = Image.new('RGBA', size, (0, 0, 0, 0))
    img.alpha_composite(shadow)
    d = ImageDraw.Draw(img)
    d.polygon(pts, fill=(255, 255, 255, 255), outline=(20, 20, 20, 255), width=max(1, int(1.3 * s)))
    return img, (int(3 * s), int(3 * s))

POINTER, HOT = make_pointer(K)

@lru_cache(maxsize=4)
def load(path):
    im = Image.open(path).convert('RGB')
    if im.size != (W, H):
        im = im.resize((W, H), Image.LANCZOS)
    return im

def caption_layer(text, step):
    # Caption pill like the earlier demo: a numbered badge and a short label.
    f = ImageFont.truetype(a.ui_font or '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', int(23 * K))
    fb = ImageFont.truetype(a.ui_font or '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', int(19 * K))
    tw = f.getbbox(text)[2]
    h = int(46 * K); pad = int(12 * K); badge = int(30 * K)
    w = pad + badge + pad + tw + pad * 2
    im = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle((0, 0, w - 1, h - 1), radius=int(10 * K), fill=(14, 16, 20, 225), outline=(255, 255, 255, 40), width=2)
    bx, by = pad, (h - badge) // 2
    d.rounded_rectangle((bx, by, bx + badge, by + badge), radius=int(6 * K), fill=(255, 107, 26, 255))
    num = f'{step:02d}'
    nb = fb.getbbox(num)
    d.text((bx + (badge - nb[2]) / 2, by + (badge - nb[3]) / 2 - 1), num, font=fb, fill=(15, 15, 15, 255))
    tb = f.getbbox(text)
    d.text((bx + badge + pad, (h - tb[3]) / 2 - 2), text, font=f, fill=(245, 245, 245, 255))
    return im

@lru_cache(maxsize=16)
def cap_cached(text, step):
    return caption_layer(text, step)

out_w = a.width; out_h = out_w * 9 // 16
cmd = ['ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{out_w}x{out_h}', '-r', str(a.fps), '-i', '-',
       '-c:v', 'libx264', '-preset', 'slow', '-crf', str(a.crf), '-pix_fmt', 'yuv420p', '-profile:v', 'high', '-level', '5.2' if out_w > 1920 else '4.2',
       '-r', str(a.fps), '-movflags', '+faststart', a.out]
p = subprocess.Popen(cmd, stdin=subprocess.PIPE)
for i, fr in enumerate(frames):
    im = load(fr['img']).copy()
    if fr.get('cursor', True) and fr.get('x') is not None:
        x, y = fr['x'] * K, fr['y'] * K
        im.paste(POINTER, (int(x - HOT[0]), int(y - HOT[1])), POINTER)
    if a.captions and fr.get('cap'):
        c = cap_cached(fr['cap'], fr.get('step', 1))
        alpha = fr.get('capAlpha', 1.0)
        cx, cy = fr.get('capPos', [None, None])
        px = int(cx * K - c.width / 2) if cx is not None else (W - c.width) // 2
        py = int(cy * K) if cy is not None else int(H - 90 * K - c.height)
        if alpha < 1:
            c = c.copy(); c.putalpha(c.getchannel('A').point(lambda v: int(v * alpha)))
        im.paste(c, (px, py), c)
    if fr.get('fade') is not None:
        im = Image.blend(Image.new('RGB', im.size, (0, 0, 0)), im, max(0.0, min(1.0, fr['fade'])))
    if out_w != W:
        im = im.resize((out_w, out_h), Image.LANCZOS)
    p.stdin.write(im.tobytes())
    if i % 300 == 0:
        print(f'frame {i}/{len(frames)}', flush=True)
p.stdin.close(); p.wait()
print('done', a.out)
