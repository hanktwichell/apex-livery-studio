"""Merge researched brand colours into the app's brand data.

    python3 tools/brand_colours/apply_research.py [research/*.json ...] [--dry-run]

Each research file is a JSON list of entries:

    {"brand": "KTM", "source": "https://...", "kind": "reference",
     "colors": [{"name": "Orange", "hex": "#FF6600", "pantone": "1505 C"}, ...],
     "category": "Manufacturers", "series": ["MotoGP"]}

`category` is needed only for a brand not in the data yet; `series` tags are added to the
brand's. A colour near one the brand already has (brand_data.NEAR) is left out, unless its
source is of a better kind, when its value replaces the other. Every colour keeps its source.
With no files given, every file in research/ is applied, in name order.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import brand_data as d  # noqa: E402

SERIES = ('WEC', 'F1', 'NASCAR', 'IndyCar', 'MotoGP')


def apply(brands: list[dict], entries: list[dict], log=print) -> int:
    by_name = {b['name'].lower(): b for b in brands}
    n = 0
    for e in entries:
        name, src, kind = e['brand'], e['source'], e.get('kind', 'reference')
        if not src.startswith('http'):
            raise ValueError(f'{name}: source must be a URL')
        b = by_name.get(name.lower())
        if b is None:
            if not e.get('category'):
                raise ValueError(f'{name}: new brand needs a category')
            b = {'name': name, 'category': e['category'], 'colors': [], 'source': src, 'kind': kind}
            d.insert(brands, b)
            by_name[name.lower()] = b
            log(f'+ {name} ({e["category"]})')
        for s in e.get('series', []):
            if s not in SERIES:
                raise ValueError(f'{name}: unknown series {s}')
            b.setdefault('series', [])
            if s not in b['series']:
                b['series'].append(s)
                b['series'].sort(key=SERIES.index)
        changed = d.merge_colours(b, e['colors'], src, kind)
        if changed:
            n += 1
            log(f'  {name}: ' + ', '.join(f'{c["name"]} {c["hex"]}' for c in changed))
    return n


def main(argv: list[str]) -> int:
    dry = '--dry-run' in argv
    files = [Path(a) for a in argv if not a.startswith('--')] or sorted((Path(__file__).parent / 'research').glob('*.json'))
    brands = d.load()
    for f in files:
        print(f'== {f.name}')
        apply(brands, json.loads(f.read_text(encoding='utf-8')))
    errs = d.check(brands)
    if errs:
        print('\n'.join(errs))
        return 1
    if not dry:
        d.dump(brands)
    print(f'{len(brands)} brands, {sum(len(b["colors"]) <= 2 for b in brands)} with one or two colours')
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
