"""Run with LMU_MODELS set to the original extracted 58-model package."""
import json
import os
from pathlib import Path
import struct
import unittest

from align_lmu_cockpit import align


def unpack(data):
    magic, version, size, length, kind = struct.unpack_from('<4sIII4s', data)
    if (magic, version, size, kind) != (b'glTF', 2, len(data), b'JSON'):
        raise ValueError('Invalid container')
    return json.loads(data[20:20 + length]), data[20 + length:]


class CockpitTest(unittest.TestCase):
    def test_unknown_rejected(self):
        with self.assertRaises(ValueError):
            align(b'unknown')

    @unittest.skipUnless(os.getenv('LMU_MODELS'), 'Set LMU_MODELS for fleet checks')
    def test_full_fleet(self):
        root = Path(os.environ['LMU_MODELS'])
        catalog = json.loads((root / 'catalog.json').read_text())
        self.assertEqual(len(catalog), 58)
        changed = set()
        expected = {'studio-12', 'studio-13', 'studio-14', 'studio-32', 'studio-57'}
        for row in catalog:
            code = row['code']
            with self.subTest(code=code):
                data = (root / row['file']).read_bytes()
                if code not in expected:
                    with self.assertRaises(ValueError):
                        align(data)
                    continue
                result = align(data)
                before, old_bin = unpack(data)
                after, new_bin = unpack(result)
                self.assertEqual(old_bin, new_bin)
                wheel, = [n for n in before['nodes'] if n['name'].endswith('_SWHEEL_lod0.gmt')]
                anchor, = [n for n in before['nodes'] if n['name'].endswith('_SWHEEL_DECALS.gmt')]
                self.assertLess(wheel.get('translation', [0, 0, 0])[1], .1)
                self.assertGreater(anchor['translation'][1], .5)
                wheel['translation'] = anchor['translation']
                self.assertEqual(before, after)
                with self.assertRaises(ValueError):
                    align(result)
                changed.add(code)
        self.assertEqual(changed, expected)


if __name__ == '__main__':
    unittest.main()
