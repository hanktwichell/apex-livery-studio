"""Fetch factory paint colors from CarWhere's public color pages.

CarWhere (www.carwhere.com/car-colors/<make>) lists each make's exterior colors with the
paint codes, the paint type and an approximate on-screen swatch. Its robots.txt allows
fetching and AI input (Content-Signal ai-input=yes). Pages are fetched one per second.

    python3 fetch_carwhere.py [make ...]   writes research/carwhere.json
"""
import html
import json
import os
import re
import sys
import time
import urllib.request

MAKES = ['porsche', 'bmw', 'ferrari', 'lamborghini', 'mclaren', 'audi']
UA = 'Mozilla/5.0 (compatible; liveryhaus-paint-library)'
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'research', 'carwhere.json')


def get(url):
    req = urllib.request.Request(url, headers={'User-Agent': UA})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read().decode('utf-8', 'replace')


def parse_color(url, page):
    desc = re.search(r'<meta name="description" content="([^"]*)"', page)
    hexm = re.search(r'Approximate on-screen swatch \((?:<!-- -->)?(#[0-9a-fA-F]{6})', page)
    h1 = re.search(r'<h1[^>]*>(.*?)</h1>', page, re.S)
    if not (desc and hexm and h1):
        return None
    d = html.unescape(desc.group(1))
    title = html.unescape(re.sub(r'<!--.*?-->|<[^>]+>', '', h1.group(1))).strip()
    m = re.match(r'(.*?) \(([^)]*)\): (.*?) paint', d)
    codes = []
    kind = ''
    if m:
        codes = [c.strip() for c in re.split(r'[,/]', m.group(2)) if c.strip()]
        kind = m.group(3).strip().lower()
    years = re.search(r'between (\d{4}) and (\d{4})', d) or re.search(r'in (\d{4})', d)
    return {
        'title': title,
        'codes': codes,
        'kind': kind,
        'hex': hexm.group(1).lower(),
        'years': list(years.groups()) if years else [],
        'description': d,
        'url': url,
    }


def main():
    makes = sys.argv[1:] or MAKES
    data = {}
    if os.path.exists(OUT):
        data = json.load(open(OUT))
    for make in makes:
        index = get(f'https://www.carwhere.com/car-colors/{make}')
        urls = sorted(set(re.findall(rf'https://www\.carwhere\.com/car-colors/{make}/[a-z0-9-]+', index)))
        print(make, len(urls), 'colors', flush=True)
        rows = []
        for url in urls:
            time.sleep(1)
            try:
                row = parse_color(url, get(url))
            except Exception as e:  # keep going; report the miss
                print('  fail', url, e, flush=True)
                continue
            if row:
                rows.append(row)
            else:
                print('  no data', url, flush=True)
        data[make] = rows
        json.dump(data, open(OUT, 'w'), indent=1)
    print('wrote', OUT)


if __name__ == '__main__':
    main()
