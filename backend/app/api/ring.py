import math

from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from fastapi.responses import Response

from app.services.ring_tryon_processor import process_ring_try_on

router = APIRouter(prefix="/api/ring", tags=["ring"])
MAX_HAND_BYTES = 15 * 1024 * 1024
MAX_RING_BYTES = 8 * 1024 * 1024


@router.post("/try-on", response_class=Response)
async def try_on_ring(
    hand_image: UploadFile = File(...),
    ring_image: UploadFile = File(...),
    selected_finger: str = Form(...),
    landmarks: str = Form(...),
    manual_scale: float = Form(1.0),
    position_offset: float = Form(0.0),
    finger_geometry: str | None = Form(None),
):
    if hand_image.content_type not in {"image/jpeg", "image/png", "image/webp"}:
        raise HTTPException(status_code=400, detail="Hand image must be JPG, PNG, or WEBP.")
    if ring_image.content_type != "image/png":
        raise HTTPException(status_code=400, detail="Ring image must be a transparent PNG.")
    if not math.isfinite(manual_scale) or not math.isfinite(position_offset):
        raise HTTPException(status_code=400, detail="Ring scale and position must be finite numbers.")

    hand_bytes = await hand_image.read(MAX_HAND_BYTES + 1)
    ring_bytes = await ring_image.read(MAX_RING_BYTES + 1)
    if not hand_bytes:
        raise HTTPException(status_code=400, detail="Hand image is empty.")
    if not ring_bytes:
        raise HTTPException(status_code=400, detail="Ring image is empty.")
    if len(hand_bytes) > MAX_HAND_BYTES:
        raise HTTPException(status_code=413, detail="Hand image must be smaller than 15 MB.")
    if len(ring_bytes) > MAX_RING_BYTES:
        raise HTTPException(status_code=413, detail="Ring PNG must be smaller than 8 MB.")

    try:
        image_bytes = process_ring_try_on(
            hand_bytes,
            ring_bytes,
            selected_finger,
            landmarks,
            manual_scale,
            position_offset,
            finger_geometry,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except OSError as exc:
        raise HTTPException(status_code=422, detail="Could not decode the uploaded image files.") from exc

    return Response(
        content=image_bytes,
        media_type="image/png",
        headers={"Content-Disposition": 'inline; filename="ring-try-on.png"'},
    )
