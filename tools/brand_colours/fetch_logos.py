"""Fetch brand logo files and website icons, for logo_colours.py to read.

    python3 tools/brand_colours/fetch_logos.py wikidata NAMES.txt OUT.json
        Looks up each brand (one per line, "Name<TAB>website" where the website is known) on
        Wikidata and writes the Commons file of its logo (P154) and its website (P856).
        A name with several candidates is decided by the website; one left ambiguous is listed
        under "ambiguous" for a person to pick.
    python3 tools/brand_colours/fetch_logos.py logos OUT.json DIR
        Downloads each Commons logo into DIR (Special:FilePath, a 500 px PNG for rasters).
    python3 tools/brand_colours/fetch_logos.py icons DOMAINS.txt DIR
        Downloads each website's icon from icons.duckduckgo.com into DIR.

Needs the cloud environment that allows Wikimedia (commons, upload, wikidata, en.wikipedia)
and icons.duckduckgo.com; the default environment refuses them. Wikimedia asks automated
clients for a contact in the User-Agent: set BRAND_FETCH_CONTACT (a URL, such as the repo's).
Without it, Wikimedia throttles to about one file a minute. Downloads already in DIR are skipped,
so a stopped run picks up where it left off. 429 answers back off and retry.
"""
from __future__ import annotations

import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

UA = 'LMUPaintBoothBrandColours/1.0' + (f' ({os.environ["BRAND_FETCH_CONTACT"]})' if os.environ.get('BRAND_FETCH_CONTACT') else '')
SPARQL = 'https://query.wikidata.org/sparql'
PAUSE = float(os.environ.get('BRAND_FETCH_PAUSE', '4'))


def get(url: str, tries: int = 6) -> bytes:
    wait = 30.0
    for i in range(tries):
        req = urllib.request.Request(url, headers={'User-Agent': UA})
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code in (429, 503) and i + 1 < tries:
                ra = e.headers.get('Retry-After')
                time.sleep(float(ra) if ra and ra.isdigit() else wait)
                wait *= 2
                continue
            raise
    raise RuntimeError('unreachable')


def host(url: str) -> str:
    h = urllib.parse.urlparse(url if '//' in url else '//' + url).hostname or ''
    return h.removeprefix('www.').lower()


def wikidata(names_file: str, out_file: str) -> None:
    rows = [l.rstrip('\n').split('\t') for l in Path(names_file).read_text(encoding='utf-8').splitlines() if l.strip()]
    out = json.loads(Path(out_file).read_text()) if Path(out_file).exists() else {'found': {}, 'ambiguous': {}, 'missing': []}
    for row in rows:
        name, site = row[0], (row[1] if len(row) > 1 else '')
        if name in out['found'] or name in out['ambiguous'] or name in out['missing']:
            continue
        q = ('SELECT ?item ?logo ?site WHERE { ?item rdfs:label|skos:altLabel %s@en . ?item wdt:P154 ?logo . '
             'OPTIONAL { ?item wdt:P856 ?site } }') % json.dumps(name)
        data = json.loads(get(SPARQL + '?format=json&query=' + urllib.parse.quote(q)))
        hits: dict[str, dict] = {}
        for b in data['results']['bindings']:
            it = hits.setdefault(b['item']['value'], {'logo': urllib.parse.unquote(b['logo']['value'].rsplit('/', 1)[1]), 'sites': set()})
            if 'site' in b:
                it['sites'].add(host(b['site']['value']))
        if site:
            match = {k: v for k, v in hits.items() if host(site) in v['sites']}
            hits = match or hits
        if len(hits) == 1:
            (item, v), = hits.items()
            out['found'][name] = {'item': item, 'logo': v['logo'], 'sites': sorted(v['sites'])}
        elif hits:
            out['ambiguous'][name] = [{'item': k, 'logo': v['logo'], 'sites': sorted(v['sites'])} for k, v in hits.items()]
        else:
            out['missing'].append(name)
        Path(out_file).write_text(json.dumps(out, indent=1, ensure_ascii=False))
        time.sleep(1)


def logos(found_file: str, out_dir: str) -> None:
    found = json.loads(Path(found_file).read_text())['found']
    dest = Path(out_dir)
    dest.mkdir(parents=True, exist_ok=True)
    for name, v in found.items():
        f = v['logo']
        svg = f.lower().endswith('.svg')
        path = dest / (safe(name) + ('.svg' if svg else '.png'))
        if path.exists():
            continue
        url = 'https://commons.wikimedia.org/wiki/Special:FilePath/' + urllib.parse.quote(f)
        if not svg:
            url += '?width=500'
        try:
            path.write_bytes(get(url))
            print('ok', name)
        except urllib.error.HTTPError as e:
            print('fail', name, e.code)
        time.sleep(PAUSE)


def icons(domains_file: str, out_dir: str) -> None:
    dest = Path(out_dir)
    dest.mkdir(parents=True, exist_ok=True)
    for line in Path(domains_file).read_text().splitlines():
        dom = host(line.strip())
        if not dom or (dest / f'{dom}.ico').exists():
            continue
        try:
            data = get(f'https://icons.duckduckgo.com/ip3/{dom}.ico', tries=2)
            (dest / f'{dom}.ico').write_bytes(data)
            print('ok', dom)
        except urllib.error.HTTPError as e:
            print('fail', dom, e.code)
        time.sleep(0.5)


def safe(name: str) -> str:
    return ''.join(c if c.isalnum() or c in '-_' else '_' for c in name)


if __name__ == '__main__':
    cmd, *args = sys.argv[1:]
    {'wikidata': wikidata, 'logos': logos, 'icons': icons}[cmd](*args)
