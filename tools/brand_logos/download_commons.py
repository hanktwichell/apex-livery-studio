"""Download the Commons logo files a plan lists, for build_pack.py.

    python3 tools/brand_logos/download_commons.py PLAN.json OUT_DIR

PLAN.json is a list of {"company", "variant", "file"} entries (file is a Wikimedia Commons
file name; an entry with "site": "en.wikipedia.org" names a file used on English Wikipedia). Each file is saved as OUT_DIR/<company>/<variant>.svg (or .png, as a 1000 px
render). Files already there are skipped, so a stopped run picks up where it left off.

Wikimedia throttles clients that share an address with many others (cloud sessions) and
clients without a contact in the User-Agent. Run it from a home connection, with
BRAND_FETCH_CONTACT set to a contact URL such as the repo's.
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

CONTACT = os.environ.get('BRAND_FETCH_CONTACT', 'https://github.com/hanktwichell/apex-livery-studio')
UA = f'ApexLiveryStudioBrandLogos/1.0 ({CONTACT})'
PAUSE = float(os.environ.get('BRAND_FETCH_PAUSE', '1'))


def get(url: str) -> bytes:
    wait = 30.0
    for i in range(6):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': UA}), timeout=90) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code in (429, 503) and i < 5:
                ra = e.headers.get('Retry-After')
                time.sleep(min(float(ra), 900) if ra and ra.isdigit() else wait)
                wait *= 2
                continue
            raise
    raise RuntimeError('unreachable')


def main(plan_file: str, out_dir: str) -> None:
    plan = json.loads(Path(plan_file).read_text(encoding='utf-8'))
    out = Path(out_dir)
    failed = []
    for i, e in enumerate(plan):
        svg = e['file'].lower().endswith('.svg')
        if not e['file'].lower().endswith(('.svg', '.png', '.jpg', '.jpeg', '.gif')):
            continue
        path = out / e['company'] / (e['variant'] + ('.svg' if svg else '.png'))
        if path.exists():
            continue
        site = e.get('site', 'commons.wikimedia.org')
        url = f'https://{site}/wiki/Special:FilePath/' + urllib.parse.quote(e['file'])
        if not svg:
            url += '?width=1000'
        try:
            data = get(url)
        except Exception as ex:  # noqa: BLE001 - keep going, report at the end
            failed.append({**e, 'error': str(ex)})
            print('fail', e['company'], e['file'], ex, flush=True)
            continue
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
        print(f'{i + 1}/{len(plan)} ok', e['company'], '/', e['variant'], flush=True)
        time.sleep(PAUSE)
    (out / 'failed.json').write_text(json.dumps(failed, indent=1, ensure_ascii=False), encoding='utf-8')
    print('done;', len(failed), 'failed')


if __name__ == '__main__':
    main(*sys.argv[1:])
