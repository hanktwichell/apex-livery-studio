"""Fetch each brand's logo from its own website and write its flat colors as a research file.

    python3 tools/brand_colours/fetch_site_logos.py SITES.txt DIR OUT.json

SITES.txt has one "Name<TAB>domain" per line. For each site the home page is read and the logo
is taken from, in order: an inline <svg> marked as the logo, an <img> marked as the logo (SVG
first), the SVG site icon or mask icon, then the apple-touch-icon. Downloads go into DIR (kept,
so a re-run skips them); OUT.json is a research file for apply_research.py, kind "logo-file",
with the logo's address as the source. Check the colors by eye before applying it: a site can
mark a partner's or a campaign's image as "logo".

Run it where the brands' sites are reachable; most are not in the cloud environments' allowlist.
"""
from __future__ import annotations

import http.client
import json
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from html import unescape
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fetch_logos import safe  # noqa: E402
from logo_colours import colours  # noqa: E402

UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'
_ATTR = re.compile(r'([\w:-]+)\s*=\s*("[^"]*"|\'[^\']*\'|[^\s>]+)')


class _Redirects(urllib.request.HTTPRedirectHandler):
    # Python before 3.11 does not follow 308; these requests are GETs, so it is safe to.
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if code == 308:
            code = 307
        return super().redirect_request(req, fp, code, msg, headers, newurl)

    def http_error_308(self, req, fp, code, msg, headers):
        return self.http_error_302(req, fp, code, msg, headers)


_OPENER = urllib.request.build_opener(_Redirects)


def get(url: str) -> tuple[bytes, str]:
    url = urllib.parse.quote(url, safe=":/?&=%#;,+@!$'()*[]~")
    req = urllib.request.Request(url, headers={'User-Agent': UA, 'Accept': '*/*'})
    with _OPENER.open(req, timeout=30) as r:
        return r.read(), r.geturl()


def attrs(tag: str) -> dict[str, str]:
    return {k.lower(): unescape(v.strip('"\'')) for k, v in _ATTR.findall(tag)}


def is_logo(text: str) -> bool:
    return 'logo' in text.lower()


def find_logo(html: str, base: str) -> tuple[str, str | bytes] | None:
    """('svg', inline markup) or ('url', address) of the page's logo."""
    # Inline SVG: the svg tag itself or the 400 characters of markup before it say "logo".
    for m in re.finditer(r'<svg\b[^>]*>.*?</svg>', html, re.S | re.I):
        before = html[max(0, m.start() - 400):m.start()]
        tag = m.group(0)[:m.group(0).find('>') + 1]
        last_open = before[before.rfind('<'):] if '<' in before else ''
        if (is_logo(tag) or is_logo(last_open)) and len(m.group(0)) > 200:
            return 'svg', m.group(0)
    imgs = []
    for m in re.finditer(r'<img\b[^>]*>', html, re.I):
        a = attrs(m.group(0))
        src = a.get('src') or a.get('data-src') or ''
        if src and not src.startswith('data:') and is_logo(' '.join([src, a.get('alt', ''), a.get('class', ''), a.get('id', '')])):
            imgs.append(urllib.parse.urljoin(base, src))
    imgs.sort(key=lambda u: not urllib.parse.urlparse(u).path.lower().endswith('.svg'))
    if imgs:
        return 'url', imgs[0]
    links = [attrs(m.group(0)) for m in re.finditer(r'<link\b[^>]*>', html, re.I)]
    for want in (lambda a: 'icon' in a.get('rel', '') and (a.get('type') == 'image/svg+xml' or a.get('href', '').endswith('.svg')),
                 lambda a: 'mask-icon' in a.get('rel', ''),
                 lambda a: 'apple-touch-icon' in a.get('rel', '')):
        for a in links:
            if a.get('href') and want(a):
                return 'url', urllib.parse.urljoin(base, a['href'])
    return None


def main(sites_file: str, out_dir: str, out_file: str) -> None:
    dest = Path(out_dir)
    dest.mkdir(parents=True, exist_ok=True)
    index_file = dest / 'index.json'
    index = json.loads(index_file.read_text()) if index_file.exists() else {}
    for line in Path(sites_file).read_text(encoding='utf-8').splitlines():
        if '\t' not in line:
            continue
        name, domain = (s.strip() for s in line.split('\t')[:2])
        if name in index:
            continue
        try:
            body, final = get('https://' + domain + '/')
            found = find_logo(body.decode('utf-8', 'replace'), final)
            if not found:
                print('no logo', name)
                continue
            kind, val = found
            if kind == 'svg':
                path, source = dest / (safe(name) + '.svg'), final
                path.write_text(val, encoding='utf-8')
            else:
                data, _ = get(val)
                svg = data.lstrip()[:200].lower().find(b'<svg') >= 0
                path, source = dest / (safe(name) + ('.svg' if svg else '.png')), val
                path.write_bytes(data)
            index[name] = {'file': path.name, 'source': source}
            index_file.write_text(json.dumps(index, indent=1, ensure_ascii=False))
            print('ok', name, source)
        except (urllib.error.URLError, http.client.HTTPException, TimeoutError, OSError, ValueError) as e:
            print('fail', name, e)
        time.sleep(0.5)
    out = []
    for name, v in index.items():
        try:
            cs = colours(dest / v['file'])
        except Exception as e:  # an unreadable download
            print(f'skip {name}: {e}', file=sys.stderr)
            continue
        if cs:
            out.append({'brand': name, 'source': v['source'], 'kind': 'logo-file', 'colors': [{'hex': h} for h in cs]})
    Path(out_file).write_text(json.dumps(out, indent=1, ensure_ascii=False), encoding='utf-8')
    print(f'{len(out)} of {len(index)} logos have flat colors')


if __name__ == '__main__':
    main(*sys.argv[1:4])
