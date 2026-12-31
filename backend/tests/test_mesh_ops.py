"""Unit tests for server-side Trimesh GLB generation."""

from __future__ import annotations

import io
import sys
import unittest
from pathlib import Path

from PIL import Image, ImageDraw

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.services.mesh_ops import build_glb_from_image


def _sample_jewellery_png() -> bytes:
    img = Image.new("RGBA", (220, 220), (255, 255, 255, 255))
    draw = ImageDraw.Draw(img)
    draw.ellipse((45, 45, 175, 175), fill=(216, 170, 68, 255))
    draw.ellipse((85, 85, 135, 135), fill=(192, 16, 58, 255))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


class TestMeshOps(unittest.TestCase):
    def test_build_glb_for_modes(self) -> None:
        png = _sample_jewellery_png()
        for mode in ("pendant", "ringphoto", "earrings", "bracelet", "necklace"):
            glb = build_glb_from_image(png, mode=mode, thickness=1.0, use_ai=False)
            self.assertGreater(len(glb), 2000, f"GLB too small for mode {mode}")
            # Binary glTF magic header: b'glTF'
            self.assertEqual(glb[:4], b"glTF", f"Invalid GLB header for mode {mode}")


if __name__ == "__main__":
    unittest.main()
