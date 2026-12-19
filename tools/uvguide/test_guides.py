"""Synthetic tests. No vehicle shapes or camera observations are assumed."""

import unittest
from io import BytesIO

import numpy as np
import trimesh
from fit_pair import contained, patch, triangulate
from guides import components


class GuideTests(unittest.TestCase):
    def test_break(self):
        wire = np.zeros((20, 25), bool)
        wire[2:15, 4:15] = True
        wire[3:14, 5:14] = False
        self.assertEqual(components(wire)[2]["enclosed_voids"], 1)
        wire[2, 10] = False
        self.assertEqual(components(wire)[2]["enclosed_voids"], 0)

    def test_gap(self):
        filled = np.ones((16, 16), int)
        tri = np.int32([[0, 0], [14, 2], [1, 14]])
        self.assertTrue(contained(tri, filled, 1))
        filled[4, 4] = 0
        self.assertFalse(contained(tri, filled, 1))

    def test_pair(self):
        rng = np.random.default_rng(12)
        uv = np.mgrid[8:250:24, 12:260:24].reshape(2, -1).T
        xyz = np.column_stack(((uv - 120) / 60, rng.uniform(6, 9, len(uv))))
        K = np.array([[900.0, 0, 600], [0, 900.0, 400], [0, 0, 1.0]])

        def project(p):
            image = p @ K.T
            return image[:, :2] / image[:, 2:]

        a, b = project(xyz), project(xyz - [1, 0, 0])
        b[0] += [0, 120]
        data, good, err = triangulate(a, b, K)
        self.assertFalse(good[0])
        self.assertGreater(len(err), 100)
        np.testing.assert_allclose(data, xyz[good], atol=1e-4)
        anchors = np.column_stack([uv[good], np.ones(len(data)), np.zeros(len(data))])
        mesh = patch(data, anchors, np.ones((300, 300), int))
        blob = mesh.export(file_type="glb")
        saved = trimesh.load(
            BytesIO(blob), file_type="glb", force="mesh", process=False
        )
        np.testing.assert_allclose(saved.visual.uv, mesh.visual.uv, atol=1e-7)
        np.testing.assert_allclose(mesh.visual.uv * [4096, -4096] + [0, 4096], uv[good])


if __name__ == "__main__":
    unittest.main()
