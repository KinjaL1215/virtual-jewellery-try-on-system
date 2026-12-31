"""FastAPI backend for Aurum Jewellery Storefront, Admin Uploader & Silent Background 3D Try-On."""

from __future__ import annotations

import base64
import mimetypes
import re
from contextlib import asynccontextmanager
from typing import Any

from fastapi import BackgroundTasks, FastAPI, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response
from pydantic import BaseModel, Field

from app.config import get_settings
from app.services import catalog, geometry_ops, image_ops, mesh_ops, tripo

# Ensure proper MIME types for ES modules and binary assets on Windows
mimetypes.add_type("text/javascript", ".js")
mimetypes.add_type("text/javascript", ".mjs")
mimetypes.add_type("model/gltf-binary", ".glb")
mimetypes.add_type("application/wasm", ".wasm")
mimetypes.add_type("application/octet-stream", ".onnx")

TASK_ID_RE = re.compile(r"^[\w-]+$")
ALLOWED_DATA_FOLDERS = {
    "uploads": catalog.UPLOADS_DIR,
    "cutouts": catalog.CUTOUTS_DIR,
    "models": catalog.MODELS_DIR,
}
VALID_CATEGORIES = ("ring", "necklace", "earrings", "bracelet")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    catalog.ensure_dirs()
    catalog.queue_unprocessed_products_async(get_settings())
    yield


app = FastAPI(
    title="Aurum Fine Jewellery & Virtual Try-On API",
    version="3.0.0",
    description="Python FastAPI backend with jewellery catalog, silent background U2-Net cutout & 3D GLB generation, placement math, and optional Tripo AI reconstruction.",
    lifespan=lifespan,
)


@app.exception_handler(HTTPException)
async def http_exception_handler(_request: Request, exc: HTTPException) -> JSONResponse:
    message = exc.detail if isinstance(exc.detail, str) else str(exc.detail)
    return JSONResponse(status_code=exc.status_code, content={"error": message, "detail": message})


_boot_settings = get_settings()
app.add_middleware(
    CORSMiddleware,
    allow_origins=list(_boot_settings.cors_origins) or ["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=[
        "X-Cutout-Method",
        "X-Ring-Detected",
        "X-Hollow",
        "X-Hook-X",
        "X-Rotated-Deg",
        "X-Metal-Color",
        "X-Gem-Color",
    ],
)


class PlacementRequest(BaseModel):
    mode: str = Field(..., pattern="^(ring|bracelet|earrings|necklace)$")
    finger: str = Field("ring", pattern="^(thumb|index|middle|ring|little)$")
    hand: list[dict[str, float]] | None = None
    face: list[dict[str, float]] | None = None
    pose: list[dict[str, float]] | None = None


class ProductUpdate(BaseModel):
    name: str | None = None
    category: str | None = Field(None, pattern="^(ring|necklace|earrings|bracelet)$")
    metal: str | None = None
    weight_g: float | None = None
    price: int | None = None
    original_price: int | None = None
    badge: str | None = None
    discount_text: str | None = None
    delivery_text: str | None = None
    description: str | None = None


async def _read_image_payload(
    request: Request,
    file: UploadFile | None = None,
) -> tuple[bytes, str]:
    settings = get_settings()
    if file is not None:
        raw = await file.read()
        content_type = file.content_type or "image/png"
    else:
        raw = await request.body()
        content_type = request.headers.get("content-type", "image/png").split(";")[0].strip()

    if not raw:
        raise HTTPException(status_code=400, detail="No image data received.")
    if len(raw) > settings.max_upload_bytes:
        raise HTTPException(status_code=413, detail="Image exceeds 20 MB limit.")
    return raw, content_type


@app.get("/api/health")
def health() -> dict[str, Any]:
    settings = get_settings()
    return {
        "status": "ok",
        "backend": "python-fastapi",
        "u2net_available": image_ops.is_u2net_available(settings.u2net_model_path),
        "tripo_configured": bool(settings.tripo_api_key),
        "product_count": len(catalog.list_products()),
    }


# ---------- Storefront & Admin Catalog API (with Background 3D Generation) ----------

@app.get("/api/products")
def api_list_products(
    category: str | None = Query(None),
    metal: str | None = Query(None),
    min_weight: float | None = Query(None),
    max_weight: float | None = Query(None),
    q: str | None = Query(None),
    sort: str = Query("featured"),
) -> dict[str, Any]:
    items = catalog.list_products(
        category=category,
        metal=metal,
        min_weight=min_weight,
        max_weight=max_weight,
        query=q,
        sort=sort,
    )
    return {"products": items, "count": len(items)}


@app.get("/api/products/{product_id}")
def api_get_product(product_id: str) -> dict[str, Any]:
    item = catalog.get_product(product_id)
    if not item:
        raise HTTPException(status_code=404, detail="Product not found.")
    return item


@app.post("/api/products", status_code=201)
async def api_create_product(
    background_tasks: BackgroundTasks,
    image: UploadFile = File(...),
    name: str = Form(...),
    category: str = Form("ring"),
    price: int = Form(...),
    original_price: int | None = Form(None),
    metal: str = Form("Yellow Gold"),
    weight_g: float = Form(3.0),
    badge: str = Form("SHIPS WITHIN 48 HOURS"),
    discount_text: str = Form("100% OFF ON MAKING CHARGES"),
    delivery_text: str = Form("Express Insured Delivery"),
    description: str = Form(""),
) -> dict[str, Any]:
    settings = get_settings()
    cat = category.strip().lower()
    if cat not in VALID_CATEGORIES:
        raise HTTPException(status_code=422, detail=f"Category must be one of: {', '.join(VALID_CATEGORIES)}")
    if not name.strip():
        raise HTTPException(status_code=422, detail="Product name is required.")
    if price < 0:
        raise HTTPException(status_code=422, detail="Price must be non-negative.")

    raw = await image.read()
    if not raw:
        raise HTTPException(status_code=400, detail="Uploaded image is empty.")
    if len(raw) > settings.max_upload_bytes:
        raise HTTPException(status_code=413, detail="Image exceeds 20 MB limit.")

    product = catalog.create_product(
        image_bytes=raw,
        filename=image.filename,
        content_type=image.content_type,
        name=name,
        category=cat,
        price=price,
        original_price=original_price,
        metal=metal,
        weight_g=weight_g,
        badge=badge,
        discount_text=discount_text,
        delivery_text=delivery_text,
        description=description,
    )
    # Kick off silent background cutout + 3D GLB build immediately (never blocks upload response)
    background_tasks.add_task(catalog.process_product_assets, product["id"], settings)
    return product


@app.patch("/api/products/{product_id}")
def api_update_product(product_id: str, payload: ProductUpdate) -> dict[str, Any]:
    updated = catalog.update_product(product_id, payload.model_dump(exclude_none=True))
    if not updated:
        raise HTTPException(status_code=404, detail="Product not found.")
    return updated


@app.delete("/api/products/{product_id}")
def api_delete_product(product_id: str) -> dict[str, Any]:
    deleted = catalog.delete_product(product_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Product not found.")
    return {"deleted": True, "id": product_id}


@app.post("/api/products/{product_id}/reprocess")
def api_reprocess_product(product_id: str, background_tasks: BackgroundTasks) -> dict[str, Any]:
    item = catalog.get_product(product_id)
    if not item:
        raise HTTPException(status_code=404, detail="Product not found.")
    background_tasks.add_task(catalog.process_product_assets, product_id, get_settings())
    return {"queued": True, "id": product_id}


# ---------- Core Image / 3D / Placement / Tripo Endpoints ----------

@app.post("/api/cutout")
async def api_cutout(
    file: UploadFile = File(...),
    use_ai: bool = Query(True),
) -> Response:
    settings = get_settings()
    raw = await file.read()
    if not raw:
        raise HTTPException(status_code=400, detail="Empty file uploaded.")
    if len(raw) > settings.max_upload_bytes:
        raise HTTPException(status_code=413, detail="Image exceeds 20 MB limit.")
    try:
        png_bytes, meta = image_ops.cutout_image(
            raw,
            use_ai=use_ai,
            model_path=settings.u2net_model_path,
        )
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Could not process image: {exc}") from exc

    headers = {
        "X-Cutout-Method": str(meta["method"]),
        "X-Ring-Detected": str(meta["ring_detected"]).lower(),
        "X-Metal-Color": str(meta["metal_color"]),
        "X-Gem-Color": str(meta["gem_color"]),
    }
    return Response(content=png_bytes, media_type="image/png", headers=headers)


@app.post("/api/prepare")
async def api_prepare(
    file: UploadFile = File(...),
    mode: str = Form("photo"),
    use_ai: bool = Form(True),
    remove_bg: bool = Form(True),
    extra_turn_deg: float = Form(0.0),
    trim_front_only: bool = Form(False),
    as_json: bool = Form(False),
) -> Response:
    settings = get_settings()
    raw = await file.read()
    if not raw:
        raise HTTPException(status_code=400, detail="Empty file uploaded.")
    if len(raw) > settings.max_upload_bytes:
        raise HTTPException(status_code=413, detail="Image exceeds 20 MB limit.")
    try:
        png_bytes, meta = image_ops.prepare_jewellery(
            raw,
            mode=mode,
            use_ai=use_ai,
            remove_bg=remove_bg,
            extra_turn_deg=extra_turn_deg,
            trim_front_only=trim_front_only,
            model_path=settings.u2net_model_path,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Could not prepare image: {exc}") from exc

    if as_json:
        b64 = base64.b64encode(png_bytes).decode("ascii")
        return JSONResponse({"image": f"data:image/png;base64,{b64}", "metadata": meta})

    headers = {
        "X-Cutout-Method": str(meta["method"]),
        "X-Ring-Detected": str(meta["ring_detected"]).lower(),
        "X-Hollow": str(meta["hollow"]).lower(),
        "X-Hook-X": str(meta["hook_x"]),
        "X-Rotated-Deg": str(meta["rotated_deg"]),
        "X-Metal-Color": str(meta["metal_color"]),
        "X-Gem-Color": str(meta["gem_color"]),
    }
    return Response(content=png_bytes, media_type="image/png", headers=headers)


@app.post("/api/build-3d")
async def api_build_3d(
    file: UploadFile = File(...),
    mode: str = Form("pendant"),
    thickness: float = Form(1.0),
    use_ai: bool = Form(True),
) -> Response:
    settings = get_settings()
    raw = await file.read()
    if not raw:
        raise HTTPException(status_code=400, detail="Empty file uploaded.")
    if len(raw) > settings.max_upload_bytes:
        raise HTTPException(status_code=413, detail="Image exceeds 20 MB limit.")
    try:
        glb_bytes = mesh_ops.build_glb_from_image(
            raw,
            mode=mode,
            thickness=max(0.3, min(3.0, thickness)),
            use_ai=use_ai,
            model_path=settings.u2net_model_path,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"3D generation failed: {exc}") from exc

    return Response(
        content=glb_bytes,
        media_type="model/gltf-binary",
        headers={"Content-Disposition": f'attachment; filename="aurum-{mode}.glb"'},
    )


@app.post("/api/placement")
def api_placement(payload: PlacementRequest) -> dict[str, Any]:
    try:
        if payload.mode == "ring":
            if not payload.hand or len(payload.hand) < 21:
                raise ValueError("Hand requires 21 landmarks.")
            anchors = geometry_ops.ring(payload.hand, payload.finger)
        elif payload.mode == "bracelet":
            if not payload.hand or len(payload.hand) < 21:
                raise ValueError("Hand requires 21 landmarks.")
            anchors = geometry_ops.bracelet(payload.hand)
        elif payload.mode == "earrings":
            if not payload.face or len(payload.face) < 455:
                raise ValueError("Face requires at least 455 landmarks.")
            anchors = geometry_ops.earrings(payload.face)
        else:
            if not payload.face or len(payload.face) < 455:
                raise ValueError("Face requires at least 455 landmarks.")
            anchors = geometry_ops.necklace(payload.face, payload.pose)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return {"anchors": anchors}


@app.post("/api/tripo")
async def api_tripo_create(request: Request) -> JSONResponse:
    settings = get_settings()
    ct = request.headers.get("content-type", "")
    if "multipart/form-data" in ct.lower():
        form = await request.form()
        upload = form.get("file")
        if upload is None or not hasattr(upload, "read"):
            raise HTTPException(status_code=400, detail="Missing 'file' field in multipart upload.")
        raw = await upload.read()
        mime = getattr(upload, "content_type", None) or "image/png"
    else:
        raw, mime = await _read_image_payload(request)

    try:
        data = await tripo.create_generation_task(raw, mime, settings)
    except tripo.TripoError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
    return JSONResponse(data)


@app.get("/api/tripo/{task_id}")
async def api_tripo_status(task_id: str) -> dict[str, Any]:
    if not TASK_ID_RE.match(task_id):
        raise HTTPException(status_code=404, detail="Not found")
    settings = get_settings()
    try:
        task = await tripo.get_task_status(task_id, settings)
    except tripo.TripoError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
    return {"status": task["status"], "progress": task["progress"]}


@app.get("/api/tripo/{task_id}/model")
async def api_tripo_model(task_id: str) -> Response:
    if not TASK_ID_RE.match(task_id):
        raise HTTPException(status_code=404, detail="Not found")
    settings = get_settings()
    try:
        glb_bytes = await tripo.download_task_model(task_id, settings)
    except tripo.TripoError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
    return Response(content=glb_bytes, media_type="model/gltf-binary")


# ---------- Safe Data & Frontend Static Serving ----------

@app.get("/data/{folder}/{filename}")
def serve_data_asset(folder: str, filename: str) -> Response:
    base_dir = ALLOWED_DATA_FOLDERS.get(folder)
    if base_dir is None:
        raise HTTPException(status_code=404, detail="Not found")
    base_resolved = base_dir.resolve()
    target = (base_resolved / filename).resolve()
    if not str(target).startswith(str(base_resolved)) or not target.is_file():
        raise HTTPException(status_code=404, detail="Not found")
    ext = target.suffix.lower()
    mime_map = {
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".webp": "image/webp",
        ".glb": "model/gltf-binary",
    }
    return FileResponse(target, media_type=mime_map.get(ext, "application/octet-stream"))


@app.get("/")
def serve_index() -> Response:
    frontend = get_settings().frontend_dir.resolve()
    index = frontend / "index.html"
    if not index.is_file():
        return JSONResponse({"status": "api-only", "message": "Frontend directory not found."})
    return FileResponse(
        index,
        media_type="text/html; charset=utf-8",
        headers={"Cache-Control": "no-cache, must-revalidate"},
    )


@app.get("/{rel_path:path}")
def serve_frontend_file(rel_path: str) -> Response:
    if rel_path.startswith(("api/", "data/")):
        raise HTTPException(status_code=404, detail="Not found")
    frontend = get_settings().frontend_dir.resolve()
    target = (frontend / rel_path).resolve()
    if not str(target).startswith(str(frontend)):
        raise HTTPException(status_code=403, detail="Forbidden")
    if target.is_dir():
        target = target / "index.html"
    if not target.is_file():
        raise HTTPException(status_code=404, detail="Not found")

    ext = target.suffix.lower()
    mime_map = {
        ".js": "text/javascript; charset=utf-8",
        ".mjs": "text/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".html": "text/html; charset=utf-8",
        ".json": "application/json; charset=utf-8",
        ".svg": "image/svg+xml",
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".webp": "image/webp",
        ".glb": "model/gltf-binary",
        ".gltf": "model/gltf+json",
        ".wasm": "application/wasm",
        ".onnx": "application/octet-stream",
    }
    media_type = mime_map.get(ext) or mimetypes.guess_type(str(target))[0] or "application/octet-stream"
    headers = {"Cache-Control": "no-cache, must-revalidate"} if ext in (".html", ".js", ".mjs", ".css") else {}
    return FileResponse(target, media_type=media_type, headers=headers)
