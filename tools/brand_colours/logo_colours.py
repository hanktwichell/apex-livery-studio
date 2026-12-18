"""The flat colours of a logo file: an SVG's fills and strokes, or the main colours of an image.

    python3 tools/brand_colours/logo_colours.py FILE...      prints each file's colours as JSON
    python3 tools/brand_colours/logo_colours.py --logos FOUND.json DIR OUT.json
        A research file (apply_research.py) from the logos fetch_logos.py downloaded into DIR.
    python3 tools/brand_colours/logo_colours.py --icons NAMES.txt DIR OUT.json
        The same from website icons: NAMES.txt lines are "Name<TAB>website".

Check the colours by eye before applying a research file: a name can find the wrong company,
and an icon service can answer an unknown site with a stock icon.

A logo drawn with gradients is no source of flat colours: `colours()` returns None for it, as
it does for one with more distinct colours than a brand palette has (a photo or a crest).
"""
from __future__ import annotations

import json
import re
import sys
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import brand_data as d  # noqa: E402

MAX_COLOURS = 8
NAMED = {'black': '#000000', 'white': '#FFFFFF', 'red': '#FF0000', 'blue': '#0000FF', 'green': '#008000',
         'yellow': '#FFFF00', 'orange': '#FFA500', 'gray': '#808080', 'grey': '#808080', 'navy': '#000080'}
_PAINT = re.compile(r'(?:fill|stroke)\s*[:=]\s*["\']?\s*(#[0-9a-fA-F]{3,6}\b|rgba?\([^)]*\)|[a-zA-Z]+)')


def _css(v: str) -> str | None:
    v = v.strip()
    if v.startswith('#'):
        try:
            return d.norm_hex(v)
        except ValueError:
            return None
    m = re.match(r'rgba?\(\s*([\d.]+%?)\s*[, ]\s*([\d.]+%?)\s*[, ]\s*([\d.]+%?)\s*(?:[,/]\s*([\d.]+%?))?', v)
    if m:
        if m.group(4) is not None:
            a = m.group(4)
            if (float(a[:-1]) / 100 if a.endswith('%') else float(a)) < 0.5:
                return None
        ch = [float(x[:-1]) * 2.55 if x.endswith('%') else float(x) for x in m.groups()[:3]]
        return '#' + ''.join(f'{round(min(255, c)):02X}' for c in ch)
    return NAMED.get(v.lower())


def svg_colours(text: str) -> list[str] | None:
    if re.search(r'<(linear|radial)Gradient', text) and re.search(r'url\(#', text):
        return None
    text = re.sub(r'<(metadata|title|desc)[\s\S]*?</\1>', '', text)
    count: Counter[str] = Counter()
    for m in _PAINT.finditer(text):
        h = _css(m.group(1))
        if h:
            count[h] += 1
    # A shape with no fill paints black.
    if re.search(r'<(path|rect|circle|polygon|ellipse)\b(?![^>]*\bfill\s*=)(?![^>]*fill\s*:)', text) and \
            not re.search(r'<(svg|g)\b[^>]*fill\s*[=:]', text):
        count['#000000'] += 1
    return _cluster([h for h, _ in count.most_common()])


def image_colours(path: Path) -> list[str] | None:
    from PIL import Image
    im = Image.open(path).convert('RGBA')
    im.thumbnail((256, 256))
    px = [(r, g, b) for r, g, b, a in (im.get_flattened_data() if hasattr(im, "get_flattened_data") else im.getdata()) if a >= 200]
    if len(px) < 50:
        return None
    count = Counter(px)
    total = len(px)
    # Flat artwork: a few colours cover nearly every pixel; antialiasing makes the rest.
    common = [(c, n) for c, n in count.most_common(64) if n / total >= 0.01]
    if sum(n for _, n in common) / total < 0.8:
        return None
    return _cluster(['#%02X%02X%02X' % c for c, _ in common])


def _cluster(hexes: list[str]) -> list[str] | None:
    out: list[str] = []
    for h in hexes:
        if not any(d.distance(h, o) < d.NEAR for o in out):
            out.append(h)
    if not out or len(out) > MAX_COLOURS:
        return None
    return out


def colours(path: Path) -> list[str] | None:
    if path.suffix.lower() == '.svg':
        return svg_colours(path.read_text(encoding='utf-8', errors='replace'))
    return image_colours(path)


def _entry(name: str, path: Path, source: str, kind: str) -> dict | None:
    try:
        cs = colours(path)
    except Exception as e:  # an unreadable download
        print(f'skip {name}: {e}', file=sys.stderr)
        return None
    if not cs:
        return None
    return {'brand': name, 'source': source, 'kind': kind, 'colors': [{'hex': h} for h in cs]}


def from_logos(found_file: str, dir_: str, out_file: str) -> None:
    from fetch_logos import safe
    import urllib.parse
    found = json.loads(Path(found_file).read_text(encoding='utf-8'))['found']
    out = []
    for name, v in found.items():
        for ext in ('.svg', '.png'):
            p = Path(dir_) / (safe(name) + ext)
            if p.exists():
                e = _entry(name, p, 'https://commons.wikimedia.org/wiki/File:' + urllib.parse.quote(v['logo'].replace(' ', '_')), 'logo-file')
                if e:
                    out.append(e)
    Path(out_file).write_text(json.dumps(out, indent=1, ensure_ascii=False), encoding='utf-8')
    print(f'{len(out)} of {len(found)} logos have flat colours')


def from_icons(names_file: str, dir_: str, out_file: str) -> None:
    from fetch_logos import host
    out = []
    for line in Path(names_file).read_text(encoding='utf-8').splitlines():
        if '\t' not in line:
            continue
        name, site = line.split('\t')[:2]
        p = Path(dir_) / f'{host(site)}.ico'
        if p.exists():
            e = _entry(name, p, 'https://' + host(site), 'site-icon')
            if e:
                out.append(e)
    Path(out_file).write_text(json.dumps(out, indent=1, ensure_ascii=False), encoding='utf-8')
    print(f'{len(out)} icons have flat colours')


if __name__ == '__main__':
    a = sys.argv[1:]
    if a and a[0] == '--logos':
        from_logos(*a[1:4])
    elif a and a[0] == '--icons':
        from_icons(*a[1:4])
    else:
        print(json.dumps({p: colours(Path(p)) for p in a}, indent=1))
