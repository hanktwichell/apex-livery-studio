"""Lay out downloaded sponsor logos as the built-in logo library, and their colors as a research file.

    python3 tools/brand_logos/build_pack.py OUT_DIR RESEARCH.json

Reads, from tools/brand_logos/plans/:
  *-companies.json   company -> {folder, category, ...}: the folder is the brand's name in
                     brandColorData.ts, so the library shows a company's logos next to its colors
  *-commons.json, *-enwiki.json   the Wikimedia files download_commons.py fetched
  *-sets.json        company -> logos from the open icon sets (theSVG, gilbarbara/logos via Iconify)
and the downloads from --raw DIR (each plan's OUT_DIR, default raw/ and raw-en/ in the repo root)
plus the icon sets, from --thesvg DIR (the dist folder of the @thesvg/icons npm package) and
--iconify FILE (icons.json of @iconify-json/logos).

Writes OUT_DIR/<Company>/<Variant>.svg|png and OUT_DIR/index.json (each file's source and
license), and RESEARCH.json: each company's flat logo colors, for tools/brand_colours/apply_research.py.
Check the colors by eye before applying them.
"""
from __future__ import annotations

import argparse
import io
import json
import re
import sys
import urllib.parse
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'tools' / 'brand_colours'))
import brand_data as d  # noqa: E402
from logo_colours import colours  # noqa: E402

PLANS = Path(__file__).parent / 'plans'
MAX_SVG = 1_500_000
MAX_COLORS = 10
MAX_PX = 1000
THESVG_NAMES = {'default': 'Icon', 'color': 'Icon Color', 'mono': 'Icon Mono', 'dark': 'Icon Dark', 'light': 'Icon Light',
                'wordmark': 'Wordmark', 'wordmarkDark': 'Wordmark Dark', 'wordmarkLight': 'Wordmark Light',
                'lockup': 'Lockup', 'lockupDark': 'Lockup Dark', 'icon': 'Icon 2', 'line': 'Icon Line'}


def sniff(data: bytes) -> str | None:
    if data[:8] == b'\x89PNG\r\n\x1a\n':
        return 'png'
    if data[:3] == b'\xff\xd8\xff':
        return 'jpg'
    if data[:6] in (b'GIF87a', b'GIF89a'):
        return 'gif'
    if data[:4] == b'RIFF' and data[8:12] == b'WEBP':
        return 'webp'
    head = data[:2048].lstrip().lower()
    if b'<svg' in data[:20000].lower() and not head.startswith((b'<!doctype html', b'<html')):
        return 'svg'
    return None


def raster(data: bytes, kind: str) -> tuple[bytes, str]:
    """At most MAX_PX on the long side; GIF and WebP become PNG."""
    from PIL import Image
    im = Image.open(io.BytesIO(data))
    if kind not in ('gif', 'webp') and max(im.size) <= MAX_PX:
        return data, kind
    im.thumbnail((MAX_PX, MAX_PX))
    buf = io.BytesIO()
    if kind == 'jpg':
        im.convert('RGB').save(buf, 'JPEG', quality=90)
    else:
        im.convert('RGBA').save(buf, 'PNG', optimize=True)
        kind = 'png'
    return buf.getvalue(), kind


def flat(data: bytes) -> bool:
    import tempfile
    from logo_colours import image_colours
    with tempfile.NamedTemporaryFile(suffix='.img') as t:
        t.write(data)
        t.flush()
        try:
            return image_colours(Path(t.name)) is not None
        except Exception:  # noqa: BLE001
            return False


def safe(name: str) -> str:
    return re.sub(r'[\\/:*?"<>|]', '-', name).strip().rstrip('.') or 'Logo'


def thesvg_variants(dist: Path, slug: str) -> dict[str, str]:
    s = (dist / f'{slug}.js').read_text(encoding='utf-8')
    return dict(re.findall(r'^\s+"([\w-]+)": `([\s\S]*?)`,?$', s, re.M))


def iconify_svg(icons: dict, name: str) -> str:
    ic = icons['icons'][name]
    w = ic.get('width', icons.get('width', 16))
    h = ic.get('height', icons.get('height', 16))
    return f'<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 {w} {h}">{ic["body"]}</svg>'


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('out')
    ap.add_argument('research')
    ap.add_argument('--raw', action='append', default=[])
    ap.add_argument('--official', action='append', default=[],
                    help='a folder of logos from company sites: FOLDER/VARIANT.ext and sources.json')
    ap.add_argument('--thesvg', required=True)
    ap.add_argument('--iconify', required=True)
    a = ap.parse_args()
    raws = [Path(r) for r in (a.raw or [ROOT / 'raw', ROOT / 'raw-en'])]

    companies = {}
    for f in sorted(PLANS.glob('*-companies.json')):
        companies.update(json.loads(f.read_text(encoding='utf-8')))
    plan = []
    for f in sorted(PLANS.glob('*-commons.json')) + sorted(PLANS.glob('*-enwiki.json')):
        plan += json.loads(f.read_text(encoding='utf-8'))
    sets = {}
    for f in sorted(PLANS.glob('*-sets.json')):
        sets.update(json.loads(f.read_text(encoding='utf-8')))
    excl = {'files': [], 'companies': []}
    for f in sorted(PLANS.glob('*-exclude.json')):
        x = json.loads(f.read_text(encoding='utf-8'))
        excl['files'] += x.get('files', [])
        excl['companies'] += x.get('companies', [])
    dist = Path(a.thesvg)
    icons = json.loads(Path(a.iconify).read_text(encoding='utf-8'))

    out = Path(a.out)
    index: dict[str, dict] = {}
    files: dict[str, list[tuple[Path, str]]] = {}

    def add(company: str, variant: str, data: bytes, source: str, license_: str) -> None:
        c = companies.get(company)
        folder = safe(c['folder'] if c else company)  # Windows refuses a folder name ending in a dot
        if company in excl['companies'] or any(x in source for x in excl['files']):
            return
        kind = sniff(data)
        if kind is None or (kind == 'svg' and len(data) > MAX_SVG):
            return
        if kind != 'svg':
            data, kind = raster(data, kind)
            # Past the primary logo, keep only flat artwork: photos and product shots in a
            # company's Commons category are no logos.
            if (variant != 'Primary' or kind == 'jpg') and not flat(data):
                return
        entry = index.setdefault(folder, {'variants': []})
        names = {v['name'].lower() for v in entry['variants']}
        name, k = safe(variant), 2
        while name.lower() in names:
            name, k = f'{safe(variant)} {k}', k + 1
        fn = f'{name}.{kind}'
        p = out / folder / fn
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(data)
        entry['variants'].append({'file': fn, 'name': name, 'source': source, 'license': license_})
        files.setdefault(folder, []).append((p, source))

    for e in plan:
        site = e.get('site', 'commons.wikimedia.org')
        for raw in raws:
            hits = [p for p in (raw / e['company']).glob(glob_escape(e['variant']) + '.*')] if (raw / e['company']).is_dir() else []
            if hits:
                lic = 'See the file page (Wikimedia Commons)' if site == 'commons.wikimedia.org' else \
                    'See the file page (English Wikipedia; may be non-free)'
                add(e['company'], e['variant'], hits[0].read_bytes(),
                    f'https://{site}/wiki/File:' + urllib.parse.quote(e['file'].replace(' ', '_')), lic)
                break

    by_folder_name = {c['folder']: name for name, c in companies.items()}
    by_folder_name.update({safe(c['folder']): name for name, c in companies.items()})
    for off in map(Path, a.official):
        srcs = json.loads((off / 'sources.json').read_text(encoding='utf-8')) if (off / 'sources.json').exists() else {}
        for folder, vs in srcs.items():
            for v in vs:
                p = off / folder / v['file']
                if p.exists():
                    add(by_folder_name.get(folder, folder), v['variant'], p.read_bytes(), v.get('page') or v['url'],
                        'Official site of the company (trademark of its owner)')

    for company, entries in sets.items():
        for s in entries:
            if s['set'] == 'thesvg':
                for key, svg in thesvg_variants(dist, s['slug']).items():
                    if key.isdigit():
                        continue
                    add(company, THESVG_NAMES.get(key, key.title()), svg.encode(),
                        f'https://thesvg.org/icon/{s["slug"]}', s.get('license') or 'see theSVG')
            elif s['set'] == 'iconify-logos':
                add(company, 'Full Color Icon' if s['slug'].endswith('-icon') else 'Full Color',
                    iconify_svg(icons, s['slug']).encode(), 'https://github.com/gilbarbara/logos', 'CC0-1.0')

    for folder in index:
        # Primary first, then the order the sources gave.
        index[folder]['variants'].sort(key=lambda v: v['name'] != 'Primary')
    (out / 'index.json').write_text(json.dumps(dict(sorted(index.items())), indent=1, ensure_ascii=False) + '\n',
                                    encoding='utf-8')

    research = []
    by_folder = {safe(c['folder']): c for c in companies.values()}
    for folder, fs in sorted(files.items()):
        fs = sorted(fs, key=lambda t: t[0].stem != 'Primary')
        hexes: list[str] = []
        src = None
        # The current logo only: the primary file and the icon sets' versions. Old logos and
        # sub-brands in a company's Commons category would add colors the brand no longer uses.
        current = [t for t in fs if (t[0].stem == 'Primary' or 'thesvg.org' in t[1] or 'gilbarbara' in t[1])
                   and not re.search(r'Mono|Dark|Light', t[0].stem)]
        for p, source in current[:4]:
            try:
                cs = colours(p) or (gradient_colours(p.read_text(encoding='utf-8', errors='replace'))
                                    if p.suffix == '.svg' else None)
            except Exception:  # noqa: BLE001 - an unreadable file gives no colors
                cs = None
            if not cs:
                continue
            src = src or source
            for h in cs:
                if not any(d.distance(h, o) < d.NEAR for o in hexes):
                    hexes.append(h)
        hexes = hexes[:MAX_COLORS]
        if not hexes:
            continue
        e = {'brand': folder, 'source': src, 'kind': 'logo-file', 'colors': [{'hex': h} for h in hexes]}
        c = by_folder.get(folder)
        if c:
            e['category'] = c['category']
        research.append(e)
    Path(a.research).write_text(json.dumps(research, indent=1, ensure_ascii=False) + '\n', encoding='utf-8')
    n = sum(len(v['variants']) for v in index.values())
    print(f'{n} logos for {len(index)} companies; colors for {len(research)}')
    return 0


def gradient_colours(text: str) -> list[str] | None:
    """A logo drawn with gradients: its stop colors and flat fills, the most used first."""
    from collections import Counter
    count: Counter[str] = Counter()
    for m in re.finditer(r'(?:stop-color|fill)\s*[:=]\s*["\']?\s*(#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b)', text):
        try:
            count[d.norm_hex(m.group(1))] += 1
        except ValueError:
            pass
    out: list[str] = []
    for h, _ in count.most_common():
        if not any(d.distance(h, o) < d.NEAR for o in out):
            out.append(h)
    return out[:6] or None


def glob_escape(s: str) -> str:
    return re.sub(r'([*?\[])', r'[\1]', s)


if __name__ == '__main__':
    sys.exit(main())
