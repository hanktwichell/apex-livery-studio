"""Make src/renderer/src/editor/carPaintData.ts from research/*.json.

Each paint keeps the page it came from. The paint type (solid, metallic, pearl, matte,
satin, chrome) decides the finish in each sim (editor/carPaints.ts); the source's type is
used, corrected by the paint's name where the name says more (Frozen and Matte paints are
matte, Pearl paints are pearl).

    python3 build_data.py
"""
import json
import os
import re

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', '..', 'src', 'renderer', 'src', 'editor', 'carPaintData.ts')
MAKE_NAME = {'bmw': 'BMW', 'mclaren': 'McLaren'}


def paint_type(kind, name):
    n = name.lower()
    if re.search(r'\b(frozen|matte?|matt|opaco|magno|mat)\b', n):
        return 'matte'
    # "Satin Steel Metallic" and "Sonic Chrome Metallic" are metallic paints with those names.
    if re.search(r'\bsatin\b', n) and not re.search(r'metallic|pearl', n):
        return 'satin'
    if re.search(r'\bchrome\b', n) and not re.search(r'metallic|pearl', n):
        return 'chrome'
    if re.search(r'\b(pearl|perla|tri-?coat|neo)\b', n):
        return 'pearl'
    k = kind.lower()
    for t in ('matte', 'satin', 'pearl', 'metallic', 'solid'):
        if t in k:
            return t
    if re.search(r'\b(metallic|metallizzat[oa]|metallic)\b', n):
        return 'metallic'
    return 'solid'


def from_carwhere(make_key, row):
    make = MAKE_NAME.get(make_key, make_key.capitalize())
    d = row['description']
    name = row['title'][len(make) + 1:] if row['title'].startswith(make + ' ') else row['title']
    kind = row['kind']
    codes = row['codes']
    years = row['years']
    m = re.match(r'(.*?) is an? (\w+) ', d)
    if m:
        # "Austin Yellow Metallic is a metallic BMW yellow paint (paint code B67)."
        if m.group(1).startswith(name):
            name = m.group(1)
        kind = m.group(2)
        c = re.search(r'\(paint codes? ([^)]*)\)', d)
        if c:
            codes = [x.strip() for x in re.split(r',| and ', c.group(1)) if x.strip() and not x.strip().startswith('DBC')]
    elif 'from' in d and 'to today' in d:
        y = re.search(r'from (\d{4}) to today', d)
        if y:
            years = [y.group(1), '2026']
    elif not years:
        y = re.search(r' in (\d{4})\.', d)
        if y:
            years = [y.group(1), y.group(1)]
    if make == 'McLaren' and name.startswith('McLaren '):
        name = name  # "McLaren Orange" is the paint's name
    y0, y1 = (int(years[0]), int(years[1])) if len(years) == 2 else (0, 0)
    return [make, name, '/'.join(codes), paint_type(kind, name), row['hex'], y0, y1, row['url']]


PS_MAKE = {'Mercedes Benz': 'Mercedes-Benz'}


HUE_WORDS = {'red': 'red', 'rosso': 'red', 'blue': 'blue', 'blu': 'blue', 'green': 'green', 'verde': 'green', 'yellow': 'yellow', 'giallo': 'yellow', 'orange': 'orange', 'arancio': 'orange', 'purple': 'purple', 'violet': 'purple'}


def bad_swatch(name, hexv):
    """A swatch that can't be the paint: the source's grey placeholder, or no color for a named color."""
    if hexv.lower() == '#808080':
        return True
    if re.search(r'\b(wheel|interior|trim|stripe|roof|caliper)\b', name, re.I):
        return True
    r, g, b = (int(hexv[i:i + 2], 16) / 255 for i in (1, 3, 5))
    mx, mn = max(r, g, b), min(r, g, b)
    sat = 0 if mx == 0 else (mx - mn) / mx
    words = set(re.findall(r'[a-z]+', name.lower()))
    return any(w in HUE_WORDS for w in words) and sat < 0.12 and mx > 0.25


def from_paintscratch(row):
    make = PS_MAKE.get(row['make'], row['make'])
    name = row['name']
    t = paint_type('', name)
    if t in ('solid', 'metallic') and re.search(r'\btri-?coat\b', name, re.I):
        t = 'pearl'
    codes = [c.strip() for c in row['code'].split('/') if c.strip()]
    y0, y1 = row['years']
    return [make, name, '/'.join(codes), t, row['hex'], y0, y1, row['url']]


def same_paint(r):
    """Make and name without finish words, so one paint from two sources is kept once."""
    n = re.sub(r'\b(metallic|pearl|tri-?coat|ii+|iii)\b', '', r[1].lower())
    return (r[0].lower(), re.sub(r'[^a-z0-9]+', '', n))


def main():
    out = []
    data = json.load(open(os.path.join(HERE, 'research', 'carwhere.json')))
    for make_key, items in data.items():
        out += [from_carwhere(make_key, r) for r in items]
    ps = os.path.join(HERE, 'research', 'paintscratch.json')
    if os.path.exists(ps):
        # Where CarWhere has the paint, its entry is kept.
        have = {same_paint(r) for r in out}
        merged = {}
        for r in (from_paintscratch(x) for x in json.load(open(ps))):
            if bad_swatch(r[1], r[4]) or same_paint(r) in have:
                continue
            # One paint listed for several model years with different codes: one entry, all codes.
            k = (r[0], r[1].lower())
            m = merged.get(k)
            if not m:
                merged[k] = r
                continue
            codes = m[2].split('/') if m[2] else []
            codes += [c for c in r[2].split('/') if c and c not in codes]
            m[2] = '/'.join(codes)
            m[5], m[6] = min(m[5], r[5]), max(m[6], r[6])
        out += merged.values()
    keys = set()
    out = [r for r in out if not ((r[0], r[1], r[2]) in keys or keys.add((r[0], r[1], r[2])))]
    out.sort(key=lambda r: (r[0], r[1]))
    lines = [
        '// Made by tools/car_paints/build_data.py from tools/car_paints/research. Do not edit by hand.',
        '// [make, name, paint codes joined by "/", type, approximate hex, first year, last year, source]',
        "import type { PaintRow } from './carPaints'",
        '',
        'export const CAR_PAINT_DATA: PaintRow[] = [',
    ]
    lines += ['  ' + json.dumps(r, ensure_ascii=False) + ',' for r in out]
    lines[-1] = lines[-1].rstrip(',')
    lines.append(']')
    open(OUT, 'w', encoding='utf-8').write('\n'.join(lines) + '\n')
    from collections import Counter
    print(len(out), 'paints', Counter(r[0] for r in out), Counter(r[3] for r in out))


if __name__ == '__main__':
    main()
