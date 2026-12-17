"""Screen flat, translation-only LMU Livery Studio GLBs. Requires NumPy."""
import argparse
import json
from pathlib import Path
import re
import struct
import numpy as np


def check(path):
    data = path.read_bytes()
    length = struct.unpack_from('<I', data, 12)[0]
    doc = json.loads(data[20:20+length])
    wheels = {'tire': [], 'rim': []}
    for node in doc['nodes']:
        if any(key in node for key in ('children', 'rotation', 'scale', 'matrix')):
            raise ValueError('Expected translation-only nodes')
        if 'mesh' not in node:
            continue
        name = node['name'].upper()
        chunks = []
        for primitive in doc['meshes'][node['mesh']]['primitives']:
            a = doc['accessors'][primitive['attributes']['POSITION']]
            view = doc['bufferViews'][a['bufferView']]
            if a['componentType'] != 5126 or a['type'] != 'VEC3' or 'sparse' in a:
                raise ValueError('Expected float positions')
            offset = 28 + length + view.get('byteOffset', 0) + a.get('byteOffset', 0)
            pos = np.ndarray((a['count'], 3), '<f4', data, offset,
                             strides=(view.get('byteStride', 12), 4))
            if not np.isfinite(pos).all():
                raise ValueError('Nonfinite position in ' + name)
            chunks.append(pos)
        points = np.vstack(chunks)
        size = np.ptp(points, axis=0)
        center = (points.max(0) + points.min(0)) / 2 + node.get('translation', [0, 0, 0])
        if abs(center[0]) < .45 or not .35 < size[1] < .95:
            continue
        if re.search('TIRE|TYRE', name):
            wheels['tire'].append(center)
        elif re.search('RIM|WHEEL', name) and 'SWHEEL' not in name:
            wheels['rim'].append((size[0], center))
    if len(wheels['tire']) != 4:
        raise ValueError('Expected four tires')
    # Use the widest matching barrel to avoid rim decals, rings and spoke covers.
    results = []
    for tire in wheels['tire']:
        nearby = [(width, center) for width, center in wheels['rim']
                  if np.linalg.norm((center - tire)[[0, 2]]) < .25]
        if not nearby:
            raise ValueError('No rim at ' + str(tire))
        rim = max(nearby, key=lambda item: item[0])[1]
        results.append((rim - tire) * 1000)
    return np.array(results)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('models', nargs='+', type=Path)
    failed = False
    for model in parser.parse_args().models:
        offsets = np.abs(check(model)).max(axis=0)
        issue = bool((offsets > [35, 10, 10]).any())
        print(model.name, 'CHECK' if issue else 'OK', 'max |x y z| mm', offsets.round(2))
        failed |= issue
    raise SystemExit(int(failed))
