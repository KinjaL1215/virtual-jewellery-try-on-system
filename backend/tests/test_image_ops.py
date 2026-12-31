"""Unit tests for image_ops — direct Python port of image.test.js and front.test.js."""

from __future__ import annotations

import math
import sys
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.services import image_ops


def _make_canvas(w: int, h: int, predicate) -> np.ndarray:
    arr = np.full((h, w, 4), 255, dtype=np.uint8)
    for y in range(h):
        for x in range(w):
            if predicate(x, y):
                arr[y, x] = [150, 110, 20, 255]
    return arr


class TestImageOps(unittest.TestCase):
    def test_removes_white_around_and_inside_ring(self) -> None:
        img = _make_canvas(60, 60, lambda x, y: 12 < math.hypot(x - 30, y - 30) < 20)
        out = image_ops.remove_background(img)
        self.assertEqual(int(out[0, 0, 3]), 0)
        self.assertEqual(int(out[30, 30, 3]), 0)
        self.assertGreater(int(out[14, 30, 3]), 0)
        box = image_ops.bounds(out)
        self.assertIsNotNone(box)
        self.assertLess(box["w"], 42)

    def test_keeps_one_earring_of_pair(self) -> None:
        img = _make_canvas(60, 30, lambda x, y: 5 < y < 25 and ((5 < x < 20) or (40 < x < 55)))
        out = image_ops.remove_background(img)
        box = image_ops.first_of_pair(out)
        self.assertIsNotNone(box)
        self.assertEqual(box["w"], 14)

    def test_splits_touching_earrings(self) -> None:
        img = _make_canvas(
            60,
            30,
            lambda x, y: (5 < y < 25 and ((5 < x < 30) or (30 < x < 55))) or (y == 6 and x == 30),
        )
        out = image_ops.remove_background(img)
        box = image_ops.first_of_pair(out)
        self.assertIsNotNone(box)
        self.assertEqual(box["w"], 24)

    def test_removes_back_of_band_keeps_front(self) -> None:
        img = np.zeros((20, 20, 4), dtype=np.uint8)
        for y in range(2, 18):
            for x in range(2, 18):
                if y < 4 or y > 13 or x < 4 or x > 15:
                    img[y, x, 3] = 255
        out, rows = image_ops.front_only(img)
        self.assertEqual(int(out[2, 10, 3]), 0)
        self.assertEqual(int(out[16, 10, 3]), 255)
        self.assertIsNotNone(rows)
        self.assertGreaterEqual(rows["y"], 10)

    def test_drops_leftover_box_and_stray_bar(self) -> None:
        img = np.zeros((60, 60, 4), dtype=np.uint8)
        img[2:6, 5:55] = [0, 0, 0, 255]
        img[15:55, 10:50] = [220, 180, 150, 255]
        img[28:42, 22:38] = [190, 140, 20, 255]
        out = image_ops.clean_ring(img)
        self.assertEqual(image_ops.bounds(out), {"x": 22, "y": 28, "w": 16, "h": 14})

    def test_u2net_input_and_alpha_mapping(self) -> None:
        dummy = np.full((320, 320, 4), 128, dtype=np.uint8)
        tensor = image_ops.to_input(dummy)
        self.assertEqual(tensor.shape, (1, 3, 320, 320))
        self.assertEqual(tensor.dtype, np.float32)

        scores = np.array([0.0, 0.35, 0.75, 1.0], dtype=np.float32)
        alpha = image_ops.to_alpha(scores)
        self.assertEqual(int(alpha[0]), 0)
        self.assertEqual(int(alpha[1]), 0)
        self.assertEqual(int(alpha[2]), 255)
        self.assertEqual(int(alpha[3]), 255)


if __name__ == "__main__":
    unittest.main()
