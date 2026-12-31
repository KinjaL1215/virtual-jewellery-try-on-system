"""Unit tests for geometry_ops — direct Python port of geometry.test.js."""

from __future__ import annotations

import math
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.services import geometry_ops as g


def _pts(count: int, overrides: dict[int, dict[str, float]]) -> list[dict[str, float]]:
    arr = [{"x": 0.0, "y": 0.0} for _ in range(count)]
    for idx, pt in overrides.items():
        arr[idx] = pt
    return arr


HAND = _pts(
    21,
    {
        0: {"x": 100.0, "y": 300.0},
        5: {"x": 70.0, "y": 200.0},
        9: {"x": 100.0, "y": 200.0},
        13: {"x": 120.0, "y": 200.0},
        14: {"x": 120.0, "y": 160.0},
        17: {"x": 150.0, "y": 205.0},
    },
)

FACE = _pts(
    468,
    {
        1: {"x": 200.0, "y": 200.0},
        10: {"x": 200.0, "y": 100.0},
        152: {"x": 200.0, "y": 300.0},
        234: {"x": 120.0, "y": 190.0},
        454: {"x": 280.0, "y": 190.0},
        132: {"x": 130.0, "y": 250.0},
        361: {"x": 270.0, "y": 250.0},
    },
)


class TestGeometryOps(unittest.TestCase):
    def test_ring_sits_between_knuckles_upright(self) -> None:
        r = g.ring(HAND, "ring")[0]
        self.assertEqual((r["x"], r["y"]), (120.0, 180.0))
        self.assertLess(abs(r["angle"]), 1e-9)

    def test_bracelet_sits_below_wrist(self) -> None:
        self.assertGreater(g.bracelet(HAND)[0]["y"], 300.0)

    def test_earrings_outside_jaw_one_per_ear(self) -> None:
        left, right = g.earrings(FACE)
        self.assertLess(left["x"], 130.0)
        self.assertGreater(right["x"], 270.0)
        self.assertGreater(left["y"], 190.0)

    def test_turned_head_hides_far_earring(self) -> None:
        turned = [dict(p) for p in FACE]
        turned[1] = {"x": 135.0, "y": 200.0}
        keys = [a["key"] for a in g.earrings(turned)]
        self.assertEqual(keys, ["right"])

    def test_necklace_below_chin_with_and_without_shoulders(self) -> None:
        self.assertGreater(g.necklace(FACE)[0]["y"], 300.0)
        pose = _pts(33, {11: {"x": 330.0, "y": 400.0}, 12: {"x": 70.0, "y": 400.0}})
        n = g.necklace(FACE, pose)[0]
        self.assertGreater(n["y"], 300.0)
        self.assertLess(n["y"], 400.0)
        self.assertLess(abs(n["angle"]), 1e-9)

    def test_smoothing_moves_part_way(self) -> None:
        prev = {"x": 0.0, "y": 0.0, "size": 1.0, "angle": 0.0}
        nxt = {**prev, "x": 10.0}
        self.assertAlmostEqual(g.smooth(prev, nxt, 0.5)["x"], 5.0)


if __name__ == "__main__":
    unittest.main()
