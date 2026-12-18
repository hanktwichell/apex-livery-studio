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
    if re.search(r'\b(frozen|matte?|opaco|magno|mat)\b', n):
        return 'matte'
    if re.search(r'\bsatin\b', n):
        return 'satin'
    if re.search(r'\bchrome\b', n):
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


def main():
    rows = []
    data = json.load(open(os.path.join(HERE, 'research', 'carwhere.json')))
    for make_key, items in data.items():
        rows += [from_carwhere(make_key, r) for r in items]
    seen = set()
    out = []
    for r in sorted(rows, key=lambda r: (r[0], r[1])):
        key = (r[0], r[1], r[2])
        if key in seen:
            continue
        seen.add(key)
        out.append(r)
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
