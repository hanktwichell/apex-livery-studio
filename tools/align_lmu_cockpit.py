"""Repair five known Livery Studio 3.3 steering assemblies from their own decal anchors."""
import argparse
import hashlib
import json
from pathlib import Path
import struct

# Restrict the operation to the checked, flat, translation-only exports.
SOURCES = {
    'f90c2be03e709c45dc72d4c3076ec6b9da65d4ba6e5b7729ad8abf55870769c4': 'CADV',
    'fae2c078b13232adad3ea817d260f211439d47e7afa342231b2f0ef38a35a0be': 'CADV',
    '98fb1798706df9d815b8a7a033b8ef3d99b93fa8269532b41cd6e88bfa588b4d': 'CADV',
    '29806867fa7f75ae964502518ae7c1c25912a2f3e8cd4c3db5298278c18b7c23': 'SGC007',
    '1a73b15ea0fb730749d03e314ba4288b4a1c2f4180d755385f4c70a2754cf244': 'VW680',
}


def align(data):
    prefix = SOURCES.get(hashlib.sha256(data).hexdigest())
    if not prefix:
        raise ValueError('Unrecognized or already repaired GLB')
    size = struct.unpack_from('<I', data, 12)[0]
    doc = json.loads(data[20:20 + size])
    nodes = {n['name']: n for n in doc['nodes']}
    anchor = nodes[prefix + '_SWHEEL_DECALS.gmt']['translation']
    wheel = nodes[prefix + '_SWHEEL_lod0.gmt']
    if prefix == 'VW680':
        backing = nodes['VW680_SWHEEL_Data.gmt']['translation']
        if max(abs(a - b) for a, b in zip(anchor, backing)) > 0.000003:
            raise ValueError('Display and decal anchors disagree')
    wheel['translation'] = anchor
    chunk = json.dumps(doc, separators=(',', ':')).encode()
    chunk += b' ' * (-len(chunk) % 4)
    header = struct.pack('<4sIII4s', b'glTF', 2, len(data)-size+len(chunk), len(chunk), b'JSON')
    return header + chunk + data[20 + size:]


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('destination', type=Path)
    args = parser.parse_args()
    result = align(args.source.read_bytes())
    with args.destination.open('xb') as output:
        output.write(result)
    print(hashlib.sha256(result).hexdigest(), args.destination)
