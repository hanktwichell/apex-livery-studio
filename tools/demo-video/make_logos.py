"""Builds the demo's sponsor and number SVGs as outlined paths from fonts bundled with the app."""
import sys
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.boundsPen import BoundsPen

FONTS = sys.argv[1]
OUT = sys.argv[2]

def text_path(font_file, text, size, tracking=0.0):
    f = TTFont(font_file)
    gs = f.getGlyphSet(); cmap = f.getBestCmap(); upm = f['head'].unitsPerEm
    s = size / upm
    x = 0; parts = []; bounds = [1e9, 1e9, -1e9, -1e9]
    for ch in text:
        gname = cmap.get(ord(ch))
        if gname is None:
            x += size * 0.3; continue
        g = gs[gname]
        pen = SVGPathPen(gs); g.draw(pen)
        bp = BoundsPen(gs); g.draw(bp)
        if bp.bounds:
            b = bp.bounds
            bounds = [min(bounds[0], x + b[0] * s), min(bounds[1], -b[3] * s), max(bounds[2], x + b[2] * s), max(bounds[3], -b[1] * s)]
        parts.append(f'<path transform="translate({x:.2f} 0) scale({s:.5f} {-s:.5f})" d="{pen.getCommands()}"/>')
        x += g.width * s + tracking * size
    return parts, bounds

def svg(name, items, pad=12, bg=None, rx=0):
    # items: list of (parts, bounds, fill, dx, dy)
    minx = min(b[0] + dx for _, b, _, dx, dy in items) - pad
    miny = min(b[1] + dy for _, b, _, dx, dy in items) - pad
    maxx = max(b[2] + dx for _, b, _, dx, dy in items) + pad
    maxy = max(b[3] + dy for _, b, _, dx, dy in items) + pad
    w, h = maxx - minx, maxy - miny
    body = ''
    if bg:
        body += f'<rect x="0" y="0" width="{w:.1f}" height="{h:.1f}" rx="{rx}" fill="{bg}"/>'
    for parts, b, fill, dx, dy in items:
        body += f'<g fill="{fill}" transform="translate({dx - minx:.2f} {dy - miny:.2f})">' + ''.join(parts) + '</g>'
    open(f'{OUT}/{name}.svg', 'w').write(f'<svg xmlns="http://www.w3.org/2000/svg" width="{w:.0f}" height="{h:.0f}" viewBox="0 0 {w:.1f} {h:.1f}">{body}</svg>')

saira = f'{FONTS}/SairaCondensed-Black.ttf'
russo = f'{FONTS}/RussoOne-Regular.ttf'
racing = f'{FONTS}/RacingSansOne-Regular.ttf'

# Race number: white with a dark outline-free look on the red board.
p, b = text_path(saira, '17', 400)
svg('number-17', [(p, b, '#FFFFFF', 0, 0)], pad=6)
# Sponsors (fictional names, made for this demo).
p, b = text_path(russo, 'APEX', 200, 0.04)
svg('sponsor-apex', [(p, b, '#FFFFFF', 0, 0)], pad=8)
p, b = text_path(saira, 'VOLTRA', 200, 0.02)
p2, b2 = text_path(saira, 'ENERGY', 200, 0.02)
svg('sponsor-voltra', [(p, b, '#FF6B1A', 0, 0), (p2, b2, '#FFFFFF', b[2] + 40, 0)], pad=8)
p, b = text_path(russo, 'NORDLINE', 160, 0.06)
svg('sponsor-nordline', [(p, b, '#FFFFFF', 0, 0)], pad=8)
