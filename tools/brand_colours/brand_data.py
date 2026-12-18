"""Read and write src/renderer/src/editor/brandColorData.ts, one brand per line, as the app reads it.

Also the colour helpers the other scripts share: colour names, the near-duplicate rule
and merging extra colours into a brand.
"""
from __future__ import annotations

import colorsys
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / 'src/renderer/src/editor/brandColorData.ts'
HEADER = ("// Generated from the sources named in each entry. Brand names identify the colours; "
          "the trademarks belong to their owners.\nimport type { Brand } from './brandColors'\n\n"
          "export const BRANDS: Brand[] = [\n")
KINDS = ('official', 'logo-file', 'reference', 'site-icon')
# Best source first: when two sources give the same colour, the better one's value is kept.
KIND_RANK = {k: i for i, k in enumerate(KINDS)}
HEX = re.compile(r'^#[0-9A-F]{6}$')


def load(path: Path = DATA) -> list[dict]:
    out = []
    for line in path.read_text(encoding='utf-8').splitlines():
        s = line.strip()
        if s.startswith('{"name"'):
            out.append(json.loads(s.rstrip(',')))
    return out


def dump(brands: list[dict], path: Path = DATA) -> None:
    body = ''.join('  ' + json.dumps(b, ensure_ascii=False) + ',\n' for b in brands)
    path.write_text(HEADER + body + ']\n', encoding='utf-8')


def insert(brands: list[dict], new: dict) -> None:
    """Put a new brand in its category's run, in name order."""
    same = [i for i, b in enumerate(brands) if b['category'] == new['category']]
    at = next((i for i in same if sort_key(brands[i]['name']) > sort_key(new['name'])), (same[-1] + 1) if same else len(brands))
    brands.insert(at, new)


def sort_key(name: str) -> str:
    import unicodedata
    return ''.join(c for c in unicodedata.normalize('NFD', name) if unicodedata.category(c) != 'Mn').lower()


def norm_hex(h: str) -> str:
    h = h.strip().upper()
    if not h.startswith('#'):
        h = '#' + h
    if re.fullmatch(r'#[0-9A-F]{3}', h):
        h = '#' + ''.join(c * 2 for c in h[1:])
    if not HEX.match(h):
        raise ValueError(f'bad hex {h!r}')
    return h


def rgb(h: str) -> tuple[int, int, int]:
    h = norm_hex(h)
    return int(h[1:3], 16), int(h[3:5], 16), int(h[5:7], 16)


def _lab(h: str) -> tuple[float, float, float]:
    def lin(c: float) -> float:
        c /= 255
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    r, g, b = (lin(c) for c in rgb(h))
    x = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047
    y = 0.2126 * r + 0.7152 * g + 0.0722 * b
    z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883
    f = lambda t: t ** (1 / 3) if t > 0.008856 else 7.787 * t + 16 / 116
    fx, fy, fz = f(x), f(y), f(z)
    return 116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)


def distance(a: str, b: str) -> float:
    """CIE76 distance between two colours."""
    la, lb = _lab(a), _lab(b)
    return sum((p - q) ** 2 for p, q in zip(la, lb)) ** 0.5


# Two values closer than this are the same brand colour (an old and a new value of the same
# blue, or two sites rounding differently), so only the better-sourced one is kept.
NEAR = 16.0


def colour_name(h: str) -> str:
    """A plain English name for a colour: Black, Dark Blue, Light Grey, Red..."""
    r, g, b = (c / 255 for c in rgb(h))
    hh, l, s = colorsys.rgb_to_hls(r, g, b)
    if l < 0.08:
        return 'Black'
    if l > 0.95 and s < 0.5 or (l > 0.9 and s < 0.15):
        return 'White'
    if s < 0.12 or (l < 0.2 and s < 0.25):
        base = 'Grey'
    else:
        d = hh * 360
        if d < 12 or d >= 340:
            base = 'Red'
        elif d < 40:
            base = 'Orange' if l > 0.3 else 'Brown'
        elif d < 50:
            base = 'Gold' if l < 0.55 else 'Yellow'
        elif d < 68:
            base = 'Yellow'
        elif d < 160:
            base = 'Green'
        elif d < 195:
            base = 'Teal'
        elif d < 250:
            base = 'Blue'
        elif d < 290:
            base = 'Purple'
        else:
            base = 'Pink' if l > 0.45 else 'Red'
    if base in ('Grey',):
        return 'Dark Grey' if l < 0.35 else 'Light Grey' if l > 0.7 else 'Grey'
    if l < 0.25:
        return 'Dark ' + base if base not in ('Brown',) else base
    if l > 0.75:
        return 'Light ' + base
    return base


def unique_name(name: str, taken: list[str]) -> str:
    if name not in taken:
        return name
    n = 2
    while f'{name} {n}' in taken:
        n += 1
    return f'{name} {n}'


def merge_colours(brand: dict, extra: list[dict], source: str, kind: str) -> list[dict]:
    """Add colours from another source to a brand, leaving out any near a colour it already has.

    A colour from the brand's own guidelines replaces the value of one it is near from any other
    kind of source; otherwise the colour already there is kept.
    Returns the colours actually added or replaced.
    """
    if kind not in KINDS:
        raise ValueError(kind)
    changed = []
    before = list(brand['colors'])
    for c in extra:
        hx = norm_hex(c['hex'])
        if any(o['hex'].upper() == hx for o in brand['colors'] if o not in before):
            continue
        # Colours one source lists side by side are distinct on purpose (a white and a light
        # sand), so a colour is checked only against those the brand had before this source.
        near = [o for o in before if distance(o['hex'], hx) < NEAR]
        if kind == 'official':
            # Pure black and white stay as they are: the guidelines' near-white sand or
            # near-black ink is a colour of its own beside them.
            near = [o for o in near if o['hex'].upper() not in ('#FFFFFF', '#000000') or o['hex'].upper() == hx]
        if near:
            o = near[0]
            okind = o.get('kind', brand['kind'])
            if kind == 'official' and okind != 'official' and o['hex'].upper() != hx:
                o['hex'] = hx
                o['source'], o['kind'] = source, kind
                if c.get('pantone'):
                    o['pantone'] = c['pantone']
                changed.append(o)
            elif c.get('pantone') and not o.get('pantone') and KIND_RANK[kind] <= KIND_RANK[okind]:
                o['pantone'] = c['pantone']
            continue
        new = {'name': unique_name(c.get('name') or colour_name(hx), [o['name'] for o in brand['colors']]), 'hex': hx}
        if c.get('pantone'):
            new['pantone'] = c['pantone']
        if source != brand['source']:
            new['source'], new['kind'] = source, kind
        brand['colors'].append(new)
        changed.append(new)
    return changed


def check(brands: list[dict]) -> list[str]:
    """Problems in the data: bad hex, missing sources, repeats. Empty when it is sound."""
    errs = []
    names = set()
    for b in brands:
        n = b.get('name', '?')
        if n in names:
            errs.append(f'{n}: listed twice')
        names.add(n)
        if not b.get('source', '').startswith('http'):
            errs.append(f'{n}: no source')
        if b.get('kind') not in KINDS:
            errs.append(f'{n}: bad kind {b.get("kind")}')
        if not b.get('colors'):
            errs.append(f'{n}: no colours')
        seen = []
        for c in b.get('colors', []):
            if not HEX.match(c.get('hex', '')):
                errs.append(f'{n}: bad hex {c.get("hex")}')
            if c['name'] in seen:
                errs.append(f'{n}: colour name {c["name"]} twice')
            seen.append(c['name'])
            if 'source' in c and not c['source'].startswith('http'):
                errs.append(f'{n}: {c["name"]} has a bad source')
            if 'kind' in c and c['kind'] not in KINDS:
                errs.append(f'{n}: {c["name"]} has a bad kind')
    return errs
