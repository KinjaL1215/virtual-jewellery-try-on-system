"""FastAPI integration tests covering health, cutout, prepare, build-3d, placement, static serving, and Tripo mock."""

from __future__ import annotations

import io
import json
import os
import sys
import threading
import unittest
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient
from PIL import Image, ImageDraw

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.main import app


def _sample_ring_png() -> bytes:
    img = Image.new("RGBA", (220, 220), (255, 255, 255, 255))
    draw = ImageDraw.Draw(img)
    draw.ellipse((40, 40, 180, 180), outline=(212, 166, 64, 255), width=22)
    draw.ellipse((88, 148, 132, 192), fill=(24, 72, 200, 255))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


class _MockTripoHandler(BaseHTTPRequestHandler):
    def log_message(self, _format, *_args):  # noqa: D401
        pass

    def _send_json(self, payload: dict) -> None:
        raw = json.dumps(payload).encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_POST(self) -> None:  # noqa: N802
        length = int(self.headers.get("Content-Length", "0"))
        self.rfile.read(length)
        if self.path == "/files":
            self._send_json({"code": 0, "data": {"file_token": "tok_123"}})
        elif self.path.startswith("/generation"):
            self._send_json({"code": 0, "data": {"task_id": "task_1"}})
        else:
            self.send_response(404)
            self.end_headers()

    def do_GET(self) -> None:  # noqa: N802
        if self.path == "/m.glb":
            body = b"glTF" + b"\x00" * 128
            self.send_response(200)
            self.send_header("Content-Type", "model/gltf-binary")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        elif self.path.startswith("/tasks/"):
            port = self.server.server_address[1]
            self._send_json({
                "code": 0,
                "data": {
                    "status": "success",
                    "progress": 100,
                    "output": {"model_url": f"http://127.0.0.1:{port}/m.glb"},
                },
            })
        else:
            self.send_response(404)
            self.end_headers()


class TestAPI(unittest.TestCase):
    def setUp(self) -> None:
        self.client = TestClient(app)
        self.ring_png = _sample_ring_png()

    def test_health(self) -> None:
        r = self.client.get("/api/health")
        self.assertEqual(r.status_code, 200)
        data = r.json()
        self.assertEqual(data["status"], "ok")
        self.assertEqual(data["backend"], "python-fastapi")
        self.assertTrue(data["u2net_available"])

    def test_serves_frontend_index_and_assets(self) -> None:
        r = self.client.get("/")
        self.assertEqual(r.status_code, 200)
        self.assertIn("AURUM", r.text)

        js = self.client.get("/js/main.js")
        self.assertEqual(js.status_code, 200)
        self.assertIn("javascript", js.headers["content-type"])

        three = self.client.get("/vendor/three/build/three.module.js")
        self.assertEqual(three.status_code, 200)

    def test_cutout_and_prepare_with_u2net_onnx(self) -> None:
        r = self.client.post(
            "/api/cutout?use_ai=true",
            files={"file": ("ring.png", self.ring_png, "image/png")},
        )
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.headers["content-type"], "image/png")
        img = Image.open(io.BytesIO(r.content)).convert("RGBA")
        self.assertEqual(img.getpixel((0, 0))[3], 0)

        p = self.client.post(
            "/api/prepare",
            files={"file": ("ring.png", self.ring_png, "image/png")},
            data={"mode": "ringphoto", "use_ai": "true", "remove_bg": "true"},
        )
        self.assertEqual(p.status_code, 200)
        self.assertIn("X-Cutout-Method", p.headers)
        self.assertIn("X-Metal-Color", p.headers)

    def test_build_3d_endpoint(self) -> None:
        r = self.client.post(
            "/api/build-3d",
            files={"file": ("pendant.png", self.ring_png, "image/png")},
            data={"mode": "pendant", "thickness": "1.2", "use_ai": "false"},
        )
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.content[:4], b"glTF")

    def test_placement_endpoint(self) -> None:
        hand = [{"x": 0.0, "y": 0.0} for _ in range(21)]
        hand[0] = {"x": 100.0, "y": 300.0}
        hand[5] = {"x": 70.0, "y": 200.0}
        hand[9] = {"x": 100.0, "y": 200.0}
        hand[13] = {"x": 120.0, "y": 200.0}
        hand[14] = {"x": 120.0, "y": 160.0}
        hand[17] = {"x": 150.0, "y": 205.0}
        r = self.client.post("/api/placement", json={"mode": "ring", "finger": "ring", "hand": hand})
        self.assertEqual(r.status_code, 200)
        anchor = r.json()["anchors"][0]
        self.assertEqual((anchor["x"], anchor["y"]), (120.0, 180.0))

    def test_tripo_requires_key(self) -> None:
        with patch.dict(os.environ, {"TRIPO_API_KEY": ""}, clear=False):
            r = self.client.post("/api/tripo", content=self.ring_png, headers={"Content-Type": "image/png"})
            self.assertEqual(r.status_code, 400)
            self.assertIn("TRIPO_API_KEY", r.json()["error"])

    def test_tripo_mock_end_to_end(self) -> None:
        server = HTTPServer(("127.0.0.1", 0), _MockTripoHandler)
        port = server.server_address[1]
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            with patch.dict(
                os.environ,
                {"TRIPO_API_KEY": "test_key", "TRIPO_BASE": f"http://127.0.0.1:{port}"},
                clear=False,
            ):
                c = self.client.post("/api/tripo", content=self.ring_png, headers={"Content-Type": "image/png"})
                self.assertEqual(c.status_code, 200)
                task_id = c.json()["task_id"]
                self.assertEqual(task_id, "task_1")

                s = self.client.get(f"/api/tripo/{task_id}")
                self.assertEqual(s.status_code, 200)
                self.assertEqual(s.json()["status"], "success")

                m = self.client.get(f"/api/tripo/{task_id}/model")
                self.assertEqual(m.status_code, 200)
                self.assertEqual(m.content[:4], b"glTF")
        finally:
            server.shutdown()
            server.server_close()

    def test_path_traversal_blocked(self) -> None:
        r = self.client.get("/../backend/app/config.py")
        self.assertIn(r.status_code, (403, 404))

    def test_catalog_crud_and_background_3d_build(self) -> None:
        # List seed products
        r = self.client.get("/api/products")
        self.assertEqual(r.status_code, 200)
        self.assertGreaterEqual(r.json()["count"], 1)

        # Create a new jewellery item via Admin endpoint
        created = self.client.post(
            "/api/products",
            files={"image": ("test_ring.png", self.ring_png, "image/png")},
            data={
                "name": "Test Emerald V Ring",
                "category": "ring",
                "metal": "Yellow Gold",
                "price": "49999",
                "weight_g": "3.4",
            },
        )
        self.assertEqual(created.status_code, 201)
        pid = created.json()["id"]

        # BackgroundTasks executes in TestClient before response completes, so 3D GLB & cutout are ready
        fetched = self.client.get(f"/api/products/{pid}")
        self.assertEqual(fetched.status_code, 200)
        body = fetched.json()
        self.assertEqual(body["model_status"], "ready")
        self.assertTrue(body["cutout_url"])
        self.assertTrue(body["model_url"])

        glb = self.client.get(body["model_url"])
        self.assertEqual(glb.status_code, 200)
        self.assertEqual(glb.content[:4], b"glTF")

        # Update metadata
        upd = self.client.patch(f"/api/products/{pid}", json={"price": 45000})
        self.assertEqual(upd.status_code, 200)
        self.assertEqual(upd.json()["price"], 45000)

        # Delete item
        deleted = self.client.delete(f"/api/products/{pid}")
        self.assertEqual(deleted.status_code, 200)
        self.assertEqual(self.client.get(f"/api/products/{pid}").status_code, 404)


if __name__ == "__main__":
    unittest.main()
