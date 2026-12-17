"""Align known A424 and M4 rim assemblies. Never overwrite the source GLB."""
import argparse
import hashlib
import json
from pathlib import Path
import struct

# Original LMU Livery Studio 3.3 conversions, in catalog order 01, 02, 10, 11.
KNOWN = {
    '320dc1b9023b940af38a19c37f977aaf384999a4216f6fd35b5c6df52f91dff3': (8, .025),
    '407f173beddb3ae7a38ffbcdac8f3425a5ecc7474a76df65c292605fd0f4dccc': (8, .025),
    'bbdfb4f1542d85e72e03ffbb8cc3b9b91ed33f96037aef6eddfcedb01a1b8088': (12, .2691485),
    'c45ca3ac4c92a1d90c97fbd95ca113ed475e1324378a60d81fab0940135b06bf': (12, .2691485),
}


def align(data):
    spec = KNOWN.get(hashlib.sha256(data).hexdigest())
    if not spec:
        raise ValueError('Unknown or already corrected GLB')
    count, lift = spec
    size = struct.unpack_from('<I', data, 12)[0]
    doc = json.loads(data[20:20+size])
    tires = [n['translation'] for n in doc['nodes'] if '_TIRE_' in n['name'].upper()]
    rims = [n for n in doc['nodes'] if '_RIM' in n['name'].upper()]
    if len(tires) != 4 or len(rims) != count:
        raise ValueError('Unexpected assembly count')
    for node in rims:
        x, y, z = node['translation']
        matches = [t for t in tires if abs(t[0]-x) < .001 and abs(t[2]-z) < .001]
        if len(matches) != 1 or abs(matches[0][1]-y-lift) > .0001:
            raise ValueError(node['name'])
        node['translation'][1] = matches[0][1]
    chunk = json.dumps(doc, separators=(',', ':')).encode()
    chunk += b' ' * (-len(chunk) % 4)
    header = struct.pack('<4sIII4s', b'glTF', 2, len(data)-size+len(chunk), len(chunk), b'JSON')
    return header + chunk + data[20+size:]


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('destination', type=Path)
    args = parser.parse_args()
    corrected = align(args.source.read_bytes())
    with args.destination.open('xb') as output:
        output.write(corrected)
    print(hashlib.sha256(corrected).hexdigest(), args.destination)
