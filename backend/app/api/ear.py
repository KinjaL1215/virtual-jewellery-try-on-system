from fastapi import APIRouter, File, HTTPException, Query, UploadFile

from app.services.ear_detector import detect_ears_yolo_onnx, get_ear_model_status

router = APIRouter(prefix="/api/ear", tags=["ear"])

ALLOWED_TYPES = {"image/jpeg", "image/png", "image/webp"}


@router.get("/status")
def ear_model_status():
    return get_ear_model_status()


@router.post("/detect")
async def detect_ear_keypoints(
    file: UploadFile = File(...),
    conf_threshold: float = Query(0.35, ge=0.05, le=0.95),
):
    if file.content_type not in ALLOWED_TYPES:
        raise HTTPException(status_code=400, detail="Upload a JPG, PNG, or WEBP image.")

    data = await file.read()
    if not data:
        raise HTTPException(status_code=400, detail="Uploaded image is empty.")

    try:
        return detect_ears_yolo_onnx(data, conf_threshold=conf_threshold)
    except FileNotFoundError as exc:
        status = get_ear_model_status()
        raise HTTPException(
            status_code=503,
            detail={
                "message": str(exc),
                "bisenet_fallback_available": status["bisenet_fallback_available"],
                "hint": "Train & export YOLO ear pose weights or run ear-model/ear_server.py for BiSeNet ResNet18 fallback.",
            },
        ) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Ear detection failed: {exc}") from exc
