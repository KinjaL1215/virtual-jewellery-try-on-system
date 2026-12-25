from pathlib import Path
import io
from typing import Any

import numpy as np
from PIL import Image

BACKEND_DIR = Path(__file__).resolve().parents[2]
ROOT_DIR = BACKEND_DIR.parent
YOLO_ONNX_PATH = BACKEND_DIR / "models" / "ear_pose_yolo.onnx"
BISENET_WEIGHTS_PATH = ROOT_DIR / "ear-model" / "weights" / "resnet18_v2.pt"

KEYPOINT_NAMES = ["ear_center", "earlobe", "piercing_point", "helix_top", "tragus"]

_yolo_session = None


def get_ear_model_status() -> dict[str, Any]:
    return {
        "yolo_pose_trained": YOLO_ONNX_PATH.is_file(),
        "yolo_onnx_path": str(YOLO_ONNX_PATH),
        "bisenet_fallback_available": BISENET_WEIGHTS_PATH.is_file(),
        "bisenet_weights_path": str(BISENET_WEIGHTS_PATH),
        "keypoints": KEYPOINT_NAMES,
    }


def _load_yolo_session():
    global _yolo_session
    if _yolo_session is not None:
        return _yolo_session
    if not YOLO_ONNX_PATH.is_file():
        return None
    import onnxruntime as ort

    _yolo_session = ort.InferenceSession(
        str(YOLO_ONNX_PATH),
        providers=["CUDAExecutionProvider", "CPUExecutionProvider"],
    )
    return _yolo_session


def detect_ears_yolo_onnx(image_bytes: bytes, conf_threshold: float = 0.35) -> dict[str, Any]:
    """
    Runs trained YOLO-pose ONNX inference if weights exist; otherwise raises FileNotFoundError
    so the caller can fall back to BiSeNet or report 503 honestly.
    """
    session = _load_yolo_session()
    if session is None:
        raise FileNotFoundError(
            "Custom YOLO ear-pose ONNX model is not trained/exported yet "
            f"(expected at {YOLO_ONNX_PATH})."
        )

    img = Image.open(io.BytesIO(image_bytes)).convert("RGB")
    orig_w, orig_h = img.size
    inp_size = 640
    resized = img.resize((inp_size, inp_size), Image.Resampling.BILINEAR)
    arr = np.asarray(resized, dtype=np.float32) / 255.0
    tensor = np.transpose(arr, (2, 0, 1))[None, ...]

    input_name = session.get_inputs()[0].name
    outputs = session.run(None, {input_name: tensor})[0]
    preds = np.squeeze(outputs)
    if preds.ndim == 2 and preds.shape[0] < preds.shape[1]:
        preds = preds.T  # (N, 4 + nc + 5*3)

    results: dict[str, Any] = {"left_ear": None, "right_ear": None}
    for row in preds:
        # Standard YOLOv8/11 pose output: [xc, yc, w, h, cls0_conf, cls1_conf, kpts...]
        cls0 = float(row[4])
        cls1 = float(row[5])
        conf = max(cls0, cls1)
        if conf < conf_threshold:
            continue
        cls_id = 0 if cls0 >= cls1 else 1
        side = "left_ear" if cls_id == 0 else "right_ear"
        if results[side] is not None and results[side]["confidence"] >= conf:
            continue

        kpts = {}
        kpt_start = 6
        for idx, name in enumerate(KEYPOINT_NAMES):
            base = kpt_start + idx * 3
            if base + 2 < len(row):
                kx = float(np.clip(row[base] / inp_size, 0.0, 1.0))
                ky = float(np.clip(row[base + 1] / inp_size, 0.0, 1.0))
                kv = float(np.clip(row[base + 2], 0.0, 1.0))
                kpts[name] = {
                    "x_normalized": round(kx, 5),
                    "y_normalized": round(ky, 5),
                    "x": round(kx * orig_w),
                    "y": round(ky * orig_h),
                    "confidence": round(kv, 4),
                }

        results[side] = {
            "confidence": round(conf, 4),
            "keypoints": kpts,
        }

    return {
        "model_used": "yolo_pose_onnx",
        "width": orig_w,
        "height": orig_h,
        "conf_threshold": conf_threshold,
        **results,
    }
