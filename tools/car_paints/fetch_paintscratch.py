"""Fetch factory paint colors from PaintScratch's model-year pages.

PaintScratch (www.paintscratch.com/touch_up_paint/<Make>/<year>-<Make>-<Model>.html) lists every
factory color of a model year with its paint code and a swatch whose file name is the color's
hex value. Its robots.txt allows fetching. One page a second; a model-year page that doesn't
exist is skipped.

    python3 fetch_paintscratch.py [make ...]   writes research/paintscratch.json (only the given
                                               makes are fetched again; the rest are kept)
"""
import html
import json
import os
import re
import time
import urllib.error
import urllib.request

UA = 'Mozilla/5.0 (compatible; liveryhaus-paint-library)'
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'research', 'paintscratch.json')

# Road cars behind the race cars in LMU, iRacing and ACC: make (as PaintScratch spells it),
# model (as in its URLs), first and last model year.
MODELS = [
    ('Mercedes-Benz', 'AMG-GT', 2016, 2025),
    ('Aston-Martin', 'All-Models', 2017, 2025),
    ('Cadillac', 'CT5', 2020, 2025),
    ('Cadillac', 'CT4', 2020, 2025),
    ('Chevrolet', 'Corvette', 2014, 2025),
    ('Chevrolet', 'Camaro', 2016, 2024),
    ('Ford', 'Mustang', 2015, 2025),
    ('Ford', 'GT', 2017, 2022),
    ('Toyota', 'Supra', 2020, 2025),
    ('Toyota', 'GR86', 2022, 2025),
    ('Toyota', 'Camry', 2022, 2025),
    ('Lexus', 'RC-F', 2015, 2025),
    ('Lexus', 'LC-500', 2018, 2025),
    ('Acura', 'NSX', 2017, 2022),
    ('Acura', 'Integra', 2023, 2025),
    ('Honda', 'Civic', 2022, 2025),
    ('Nissan', 'GT-R', 2009, 2024),
    ('Nissan', 'Z', 2023, 2025),
    ('Bentley', 'All-Models', 2019, 2025),
    ('Alfa-Romeo', 'All-Models', 2017, 2025),
    ('Maserati', 'MC20', 2022, 2025),
    ('Mazda', 'MX-5', 2016, 2025),
    ('Hyundai', 'Elantra', 2021, 2025),
    ('Dodge', 'Challenger', 2015, 2023),
    ('Dodge', 'Viper', 2013, 2017),
    ('Jaguar', 'F-Type', 2014, 2024),
    ('Subaru', 'WRX', 2015, 2025),
    ('BMW', 'M4', 2015, 2025),
    ('BMW', 'M3', 2015, 2025),
    ('Audi', 'R8', 2017, 2023),
    ('Audi', 'RS5', 2018, 2025),
    ('Lamborghini', 'All-Models', 2015, 2025),
    ('Ferrari', 'All-Models', 2016, 2025),
]

CARD = re.compile(r'<a href="(https://www\.paintscratch\.com/colors/[^"]+)"[^>]*title="([^"]+)"[^>]*>(?:(?!<a href=).)*?/img/swatch/([0-9A-Fa-f]{6})\.jpg', re.S)


def get(url):
    req = urllib.request.Request(url, headers={'User-Agent': UA})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read().decode('utf-8', 'replace')


def main():
    import sys
    only = set(sys.argv[1:])
    colors = {}
    if only and os.path.exists(OUT):
        for c in json.load(open(OUT)):
            if c['url'] and not any(c['make'] == m.replace('-', ' ') for m in only):
                colors[f"{c['make']}|{c['name']}|{c['code']}"] = c
    for make, model, y0, y1 in MODELS:
        if only and make not in only:
            continue
        found = 0
        for year in range(y0, y1 + 1):
            url = f'https://www.paintscratch.com/touch_up_paint/{make}/{year}-{make}-{model}.html'
            time.sleep(1)
            try:
                page = get(url)
            except urllib.error.HTTPError:
                continue
            except Exception as e:
                print('  fail', url, e, flush=True)
                continue
            for link, title, hexv in CARD.findall(page):
                title = html.unescape(title)
                m = re.match(r'(.*) \(([^)]*)\)$', title)
                name, code = (m.group(1), m.group(2)) if m else (title, '')
                key = f"{make.replace('-', ' ')}|{name}|{code}"
                c = colors.setdefault(key, {'make': make.replace('-', ' '), 'name': name, 'code': code, 'hex': '#' + hexv.lower(), 'url': link, 'models': [], 'years': [year, year]})
                if model not in c['models']:
                    c['models'].append(model)
                c['years'] = [min(c['years'][0], year), max(c['years'][1], year)]
                found += 1
        print(make, model, found, flush=True)
    json.dump(sorted(colors.values(), key=lambda c: (c['make'], c['name'])), open(OUT, 'w'), indent=1)
    print('wrote', OUT, len(colors))


if __name__ == '__main__':
    main()
