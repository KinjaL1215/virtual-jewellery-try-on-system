from pathlib import Path
from uuid import uuid4

from fastapi import APIRouter, File, HTTPException, UploadFile

from app.services.necklace_processor import process_necklace

router = APIRouter(prefix="/api/necklace", tags=["necklace"])

BACKEND_DIR = Path(__file__).resolve().parents[2]
GENERATED_DIR = BACKEND_DIR / "generated"
GENERATED_DIR.mkdir(parents=True, exist_ok=True)

ALLOWED_TYPES = {"image/jpeg", "image/png", "image/webp"}

@router.post("/process")
async def process_necklace_upload(file: UploadFile = File(...)):
    if file.content_type not in ALLOWED_TYPES:
        raise HTTPException(status_code=400, detail="Upload a JPG, PNG, or WEBP image.")

    suffix = Path(file.filename or "necklace.webp").suffix.lower()
    if suffix not in {".jpg", ".jpeg", ".png", ".webp"}:
        suffix = ".webp"

    temp_path = GENERATED_DIR / f"input_{uuid4().hex}{suffix}"
    output_path = GENERATED_DIR / "necklace.png"

    try:
        data = await file.read()
        if not data:
            raise HTTPException(status_code=400, detail="Uploaded image is empty.")
        if len(data) > 12 * 1024 * 1024:
            raise HTTPException(status_code=413, detail="Image must be smaller than 12 MB.")
        temp_path.write_bytes(data)
        metadata = process_necklace(temp_path, output_path)
        return metadata
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Necklace processing failed: {exc}") from exc
    finally:
        temp_path.unlink(missing_ok=True)
