"""Tests of the brand colour data and scripts: python3 -m unittest tools/brand_colours/test_brand_colours.py"""
import copy
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import apply_research  # noqa: E402
import brand_data as d  # noqa: E402
import logo_colours  # noqa: E402


class DataFile(unittest.TestCase):
    def test_sound(self):
        self.assertEqual(d.check(d.load()), [])

    def test_round_trip(self):
        with tempfile.TemporaryDirectory() as t:
            p = Path(t) / 'b.ts'
            d.dump(d.load(), p)
            self.assertEqual(p.read_text(encoding='utf-8'), d.DATA.read_text(encoding='utf-8'))

    def test_research_applied(self):
        """Applying the research files again changes nothing: the data is up to date with them."""
        brands = d.load()
        before = json.dumps(brands)
        for f in sorted((Path(__file__).parent / 'research').glob('*.json')):
            apply_research.apply(brands, json.loads(f.read_text(encoding='utf-8')), log=lambda *_: None)
        self.assertEqual(json.dumps(brands), before)


class Merge(unittest.TestCase):
    def brand(self):
        return {'name': 'X', 'category': 'Tech', 'source': 'https://a', 'kind': 'reference',
                'colors': [{'name': 'Red', 'hex': '#E60012'}, {'name': 'White', 'hex': '#FFFFFF'}]}

    def test_near_kept_out(self):
        b = self.brand()
        added = d.merge_colours(b, [{'hex': '#E8001A'}, {'hex': '#F8F8F8'}, {'hex': '#0033A0'}], 'https://b', 'reference')
        self.assertEqual([c['hex'] for c in added], ['#0033A0'])
        self.assertEqual(b['colors'][-1], {'name': 'Blue', 'hex': '#0033A0', 'source': 'https://b', 'kind': 'reference'})

    def test_official_replaces(self):
        b = self.brand()
        d.merge_colours(b, [{'name': 'Brand Red', 'hex': '#E8001A', 'pantone': '485 C'}], 'https://c', 'official')
        self.assertEqual(b['colors'][0]['hex'], '#E8001A')
        self.assertEqual(b['colors'][0]['kind'], 'official')
        self.assertEqual(b['colors'][0]['pantone'], '485 C')

    def test_one_source_keeps_its_own_near_colours(self):
        b = self.brand()
        d.merge_colours(b, [{'name': 'Sand', 'hex': '#E4DCD3'}, {'name': 'Light Sand', 'hex': '#F6F3F2'}], 'https://c', 'official')
        self.assertIn('Sand', [c['name'] for c in b['colors']])
        self.assertIn('Light Sand', [c['name'] for c in b['colors']])

    def test_new_brand_needs_category(self):
        with self.assertRaises(ValueError):
            apply_research.apply([], [{'brand': 'New', 'source': 'https://x', 'colors': [{'hex': '#123456'}]}], log=lambda *_: None)
        brands = copy.deepcopy(d.load()[:3])
        apply_research.apply(brands, [{'brand': 'Aaa New', 'category': brands[0]['category'], 'source': 'https://x',
                                       'colors': [{'hex': '#123456'}], 'series': ['WEC']}], log=lambda *_: None)
        self.assertEqual(brands[0]['name'], 'Aaa New')
        self.assertEqual(brands[0]['series'], ['WEC'])


class LogoColours(unittest.TestCase):
    def test_svg(self):
        svg = ('<svg xmlns="http://www.w3.org/2000/svg"><path fill="#E12319" d="M0 0h1z"/>'
               '<path style="fill:rgb(2,25,43)" d="M0"/><rect fill="#fff"/><path fill="#E22418" d=""/></svg>')
        self.assertEqual(logo_colours.svg_colours(svg), ['#E12319', '#02192B', '#FFFFFF'])

    def test_svg_gradient(self):
        svg = '<svg><linearGradient id="g"/><path fill="url(#g)"/></svg>'
        self.assertIsNone(logo_colours.svg_colours(svg))

    def test_image(self):
        from PIL import Image, ImageDraw
        with tempfile.TemporaryDirectory() as t:
            im = Image.new('RGBA', (100, 100), (0, 0, 0, 0))
            dr = ImageDraw.Draw(im)
            dr.rectangle([0, 0, 60, 99], fill=(255, 102, 0, 255))
            dr.rectangle([61, 0, 99, 99], fill=(0, 0, 0, 255))
            p = Path(t) / 'l.png'
            im.save(p)
            self.assertEqual(logo_colours.colours(p), ['#FF6600', '#000000'])


if __name__ == '__main__':
    unittest.main()
