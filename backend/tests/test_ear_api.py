import asyncio
import io
from pathlib import Path
import sys
import unittest

from fastapi import HTTPException, UploadFile
from PIL import Image
from starlette.datastructures import Headers

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.api.ear import detect_ear_keypoints, ear_model_status


class EarApiTests(unittest.TestCase):
    def test_ear_status_reports_honest_model_availability(self) -> None:
        body = ear_model_status()
        self.assertIn("yolo_pose_trained", body)
        self.assertIn("bisenet_fallback_available", body)
        self.assertEqual(
            body["keypoints"],
            ["ear_center", "earlobe", "piercing_point", "helix_top", "tragus"],
        )

    def test_ear_detect_returns_503_when_yolo_weights_untrained(self) -> None:
        img = Image.new("RGB", (64, 64), (200, 180, 170))
        buf = io.BytesIO()
        img.save(buf, format="PNG")
        buf.seek(0)

        upload = UploadFile(
            file=buf,
            filename="sample.png",
            headers=Headers({"content-type": "image/png"}),
        )

        async def submit():
            return await detect_ear_keypoints(file=upload, conf_threshold=0.35)

        with self.assertRaises(HTTPException) as ctx:
            asyncio.run(submit())

        self.assertEqual(ctx.exception.status_code, 503)
        self.assertIn("not trained", ctx.exception.detail["message"].lower())
