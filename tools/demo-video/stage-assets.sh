#!/bin/sh
# Stages what a private beta bundles into the dev app's resources folder, so the dev build
# opens LMU templates and loads their cars offline: resources/fleet (the 58 GLBs and their
# catalog) and resources/blank-templates (templates.json, the thumbnails, and the gzipped
# PSDs the demo opens). Run from anywhere; APP_REPO points at the app checkout.
set -e
APP_REPO=${APP_REPO:-$(cd "$(dirname "$0")/../.." && pwd)}
FEED=https://raw.githubusercontent.com/hanktwichell/lmu-livery-templates/main/templates
cd "$APP_REPO"
mkdir -p resources/fleet resources/blank-templates
for f in models/*.glb; do ln -sf "$PWD/$f" resources/fleet/; done
cp models/catalog.json resources/fleet/
cd resources/blank-templates
curl -sfO "$FEED/templates.json"
python3 - "$FEED" <<'PY'
import json, sys, urllib.parse, urllib.request, concurrent.futures as cf
feed = sys.argv[1]
d = json.load(open('templates.json'))
def get(name):
    urllib.request.urlretrieve(feed + '/' + urllib.parse.quote(name), name)
names = [t['thumb'] for t in d['templates']]
# The demo opens the Porsche 963 template; add others here to open them too.
names += [t['url'] for t in d['templates'] if t['name'] == 'Template_HYPER_Porsche963']
with cf.ThreadPoolExecutor(8) as ex:
    list(ex.map(get, names))
print('staged', len(names), 'files')
PY
# The stock livery list and its pictures (about 15 MB), as a beta bundles them, so the gallery's
# Stock liveries tab shows them. The stock PSDs themselves stay a one-time download in the app.
cd "$APP_REPO"
STOCK=$(sed -n "s/^const stockCommit = '\([0-9a-f]*\)'.*/\1/p" scripts/private-beta.cjs)
mkdir -p resources/stock-liveries/previews
cd resources/stock-liveries
curl -sf -o catalog.json "https://raw.githubusercontent.com/hanktwichell/apex-livery-studio/$STOCK/stock-liveries/catalog.json"
python3 - "$STOCK" <<'PY'
import json, sys, urllib.request, concurrent.futures as cf
base = 'https://raw.githubusercontent.com/hanktwichell/apex-livery-studio/%s/stock-liveries/' % sys.argv[1]
wanted = sorted({l['preview'] for l in json.load(open('catalog.json'))['liveries']})
with cf.ThreadPoolExecutor(8) as ex:
    list(ex.map(lambda p: urllib.request.urlretrieve(base + p, p), wanted))
print('staged', len(wanted), 'stock pictures')
PY
