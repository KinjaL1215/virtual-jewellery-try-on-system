import asyncio
import io
import json
import unittest

from fastapi import UploadFile
from PIL import Image, ImageDraw
from starlette.datastructures import Headers
from starlette.responses import Response

from app.api.ring import try_on_ring
from test_ring_tryon_processor import image_bytes, sample_landmarks


class RingTryOnApiTests(unittest.TestCase):
    def test_try_on_endpoint_returns_a_png_image(self) -> None:
        hand = image_bytes(Image.new("RGB", (320, 240), (175, 125, 95)), "PNG")
        ring = Image.new("RGBA", (80, 40), (0, 0, 0, 0))
        ImageDraw.Draw(ring).rectangle((20, 10, 60, 30), fill=(210, 40, 30, 255))
        ring_data = image_bytes(ring, "PNG")

        async def submit() -> Response:
            return await try_on_ring(
                UploadFile(
                    file=io.BytesIO(hand),
                    filename="hand.png",
                    headers=Headers({"content-type": "image/png"}),
                ),
                UploadFile(
                    file=io.BytesIO(ring_data),
                    filename="ring.png",
                    headers=Headers({"content-type": "image/png"}),
                ),
                "index",
                sample_landmarks(),
                manual_scale=1.0,
                position_offset=0.0,
                finger_geometry=json.dumps(
                    {
                        "finger_id": "index",
                        "center": {"x": 0.5, "y": 0.5},
                        "axis": {"x": 1.0, "y": 0.0},
                        "width_ratio": 0.1,
                    }
                ),
            )

        response = asyncio.run(submit())

        self.assertEqual(response.media_type, "image/png")
        self.assertTrue(response.body.startswith(b"\x89PNG\r\n\x1a\n"))


if __name__ == "__main__":
    unittest.main()
