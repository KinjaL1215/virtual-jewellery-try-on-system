import io
import json
import unittest

from PIL import Image, ImageDraw

from app.services.ring_tryon_processor import process_ring_try_on


def image_bytes(image: Image.Image, format_name: str) -> bytes:
    output = io.BytesIO()
    image.save(output, format=format_name)
    return output.getvalue()


def sample_landmarks() -> str:
    points = [[0.5, 0.5] for _ in range(21)]
    points[0] = [0.5, 0.8]
    points[5] = [0.25, 0.45]
    points[6] = [0.45, 0.45]
    points[9] = [0.5, 0.4]
    points[13] = [0.7, 0.45]
    points[17] = [0.85, 0.5]
    return json.dumps(points)


class RingTryOnProcessorTests(unittest.TestCase):
    def setUp(self) -> None:
        hand = Image.new("RGB", (320, 240), (175, 125, 95))
        ring = Image.new("RGBA", (80, 40), (0, 0, 0, 0))
        ImageDraw.Draw(ring).rectangle((20, 10, 60, 30), fill=(210, 40, 30, 255))
        self.hand_bytes = image_bytes(hand, "PNG")
        self.ring_bytes = image_bytes(ring, "PNG")

    def test_places_ring_on_selected_finger_without_changing_distant_pixels(self) -> None:
        result = Image.open(
            io.BytesIO(
                process_ring_try_on(
                    self.hand_bytes,
                    self.ring_bytes,
                    "index",
                    sample_landmarks(),
                )
            )
        ).convert("RGB")

        self.assertEqual(result.size, (320, 240))
        self.assertEqual(result.getpixel((102, 108)), (210, 40, 30))
        self.assertEqual(result.getpixel((8, 8)), (175, 125, 95))

    def test_rejects_ring_png_without_transparent_background(self) -> None:
        opaque_ring = Image.new("RGBA", (20, 20), (200, 30, 20, 255))

        with self.assertRaisesRegex(ValueError, "transparent background"):
            process_ring_try_on(
                self.hand_bytes,
                image_bytes(opaque_ring, "PNG"),
                "ring",
                sample_landmarks(),
            )

    def test_rejects_missing_or_malformed_landmarks(self) -> None:
        with self.assertRaisesRegex(ValueError, "Exactly 21"):
            process_ring_try_on(self.hand_bytes, self.ring_bytes, "middle", "[]")

        with self.assertRaisesRegex(ValueError, "between 0 and 1"):
            points = json.loads(sample_landmarks())
            points[9] = [2, 0.4]
            process_ring_try_on(
                self.hand_bytes,
                self.ring_bytes,
                "middle",
                json.dumps(points),
            )

    def test_uses_measured_finger_geometry_for_exact_ring_fit(self) -> None:
        geometry = json.dumps(
            {
                "finger_id": "index",
                "center": {"x": 0.5, "y": 0.5},
                "axis": {"x": 1.0, "y": 0.0},
                "width_ratio": 0.1,
            }
        )
        result = Image.open(
            io.BytesIO(
                process_ring_try_on(
                    self.hand_bytes,
                    self.ring_bytes,
                    "index",
                    sample_landmarks(),
                    finger_geometry_json=geometry,
                )
            )
        ).convert("RGB")

        self.assertEqual(result.getpixel((160, 120)), (210, 40, 30))


if __name__ == "__main__":
    unittest.main()
