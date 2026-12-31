"""Persistent jewellery catalog store + silent background cutout & 3D GLB generation pipeline."""

from __future__ import annotations

import json
import threading
import time
import uuid
from pathlib import Path
from typing import Any

from app.config import BACKEND_DIR, Settings
from app.services import image_ops, mesh_ops

DATA_DIR = BACKEND_DIR / "data"
UPLOADS_DIR = DATA_DIR / "uploads"
CUTOUTS_DIR = DATA_DIR / "cutouts"
MODELS_DIR = DATA_DIR / "models"
CATALOG_FILE = DATA_DIR / "catalog.json"

_LOCK = threading.Lock()
_PROCESSING_IDS: set[str] = set()

SEED_PRODUCTS: list[dict[str, Any]] = [
    {
        "id": "seed-rainbow-necklace",
        "name": "Rainbow Diamond & Gemstone Pendant Necklace",
        "category": "necklace",
        "metal": "Rose Gold",
        "weight_g": 4.2,
        "price": 47218,
        "original_price": 57850,
        "rating": 4.9,
        "reviews": 14,
        "badge": "SHIPS WITHIN 48 HOURS",
        "discount_text": "100% OFF ON MAKING CHARGES",
        "delivery_text": "Delivery by 4th Jan",
        "description": "18K rose gold pendant necklace set with baguette rainbow gemstones and micro-pave diamonds.",
        "image_file": "seed_rainbow_necklace.png",
    },
    {
        "id": "seed-aanchal-vring",
        "name": "Aanchal Diamond & Gemstone V Ring",
        "category": "ring",
        "metal": "Yellow Gold",
        "weight_g": 3.6,
        "price": 93421,
        "original_price": 115215,
        "rating": 5.0,
        "reviews": 1,
        "badge": "SHIPS WITHIN 48 HOURS",
        "discount_text": "100% OFF ON MAKING CHARGES",
        "delivery_text": "Delivery by 4th Jan",
        "description": "Sculpted 22K yellow gold chevron ring with bezel ruby centerpiece and diamond rows.",
        "image_file": "seed_aanchal_vring.png",
    },
    {
        "id": "seed-snakelet-ring",
        "name": "Snakelet Diamond & Gemstone Ring",
        "category": "ring",
        "metal": "Rose Gold",
        "weight_g": 2.4,
        "price": 21953,
        "original_price": 26923,
        "rating": 5.0,
        "reviews": 1,
        "badge": "SHIPS WITHIN 48 HOURS",
        "discount_text": "100% OFF ON MAKING CHARGES",
        "delivery_text": "Delivery by 4th Jan",
        "description": "Fluid 18K rose gold wave band accented with crimson rubies and a diamond flower cluster.",
        "image_file": "seed_snakelet_ring.png",
    },
    {
        "id": "seed-lariat-necklace",
        "name": "Pritha Diamond & Gemstone Lariat Necklace",
        "category": "necklace",
        "metal": "Rose Gold",
        "weight_g": 6.1,
        "price": 84293,
        "original_price": 100204,
        "rating": 4.8,
        "reviews": 9,
        "badge": "SHIPS WITHIN 48 HOURS",
        "discount_text": "100% OFF ON MAKING CHARGES",
        "delivery_text": "Delivery by 4th Jan",
        "description": "Statement 18K rose gold lariat chain suspending a ruby-and-diamond sunburst fan pendant.",
        "image_file": "seed_lariat_necklace.png",
    },
    {
        "id": "seed-emerald-earrings",
        "name": "Emerald Halo Pear Drop Earrings",
        "category": "earrings",
        "metal": "Yellow Gold",
        "weight_g": 3.8,
        "price": 54654,
        "original_price": 67434,
        "rating": 4.9,
        "reviews": 6,
        "badge": "SHIPS WITHIN 48 HOURS",
        "discount_text": "100% OFF ON MAKING CHARGES",
        "delivery_text": "Delivery by 4th Jan",
        "description": "Pear-cut emeralds framed by sparkling white diamond halos in 18K yellow gold.",
        "image_file": "seed_emerald_earrings.png",
    },
    {
        "id": "seed-tennis-bracelet",
        "name": "Celeste Diamond & Sapphire Oval Bangle",
        "category": "bracelet",
        "metal": "Yellow Gold",
        "weight_g": 8.4,
        "price": 69850,
        "original_price": 82400,
        "rating": 4.7,
        "reviews": 11,
        "badge": "SHIPS WITHIN 48 HOURS",
        "discount_text": "100% OFF ON MAKING CHARGES",
        "delivery_text": "Delivery by 4th Jan",
        "description": "Sleek rigid oval bangle in 18K yellow gold lined with bezel diamonds and sapphire accents.",
        "image_file": "seed_tennis_bracelet.png",
    },
    {
        "id": "seed-sapphire-trilogy",
        "name": "Royal Sapphire Trilogy Ring",
        "category": "ring",
        "metal": "Yellow Gold",
        "weight_g": 4.5,
        "price": 78500,
        "original_price": 94000,
        "rating": 5.0,
        "reviews": 18,
        "badge": "BESTSELLER",
        "discount_text": "100% OFF ON MAKING CHARGES",
        "delivery_text": "Delivery by 4th Jan",
        "description": "Cushion-cut royal blue sapphire flanked by two brilliant diamonds in platinum prongs.",
        "image_file": "seed_sapphire_trilogy.png",
    },
    {
        "id": "seed-pearl-earrings",
        "name": "Aurelia Floral Pearl Drop Earrings",
        "category": "earrings",
        "metal": "Rose Gold",
        "weight_g": 2.8,
        "price": 32490,
        "original_price": 39800,
        "rating": 4.8,
        "reviews": 7,
        "badge": "NEW ARRIVAL",
        "discount_text": "100% OFF ON MAKING CHARGES",
        "delivery_text": "Delivery by 4th Jan",
        "description": "Luminous South Sea pearl drops suspended from dainty 18K rose gold floral diamond studs.",
        "image_file": "seed_pearl_earrings.png",
    },
]


def ensure_dirs() -> None:
    for d in (DATA_DIR, UPLOADS_DIR, CUTOUTS_DIR, MODELS_DIR):
        d.mkdir(parents=True, exist_ok=True)


def _read_catalog() -> list[dict[str, Any]]:
    ensure_dirs()
    if not CATALOG_FILE.is_file():
        return []
    try:
        data = json.loads(CATALOG_FILE.read_text(encoding="utf-8"))
        return data if isinstance(data, list) else []
    except (OSError, ValueError):
        return []


def _write_catalog(items: list[dict[str, Any]]) -> None:
    ensure_dirs()
    tmp = CATALOG_FILE.with_suffix(".tmp")
    tmp.write_text(json.dumps(items, indent=2), encoding="utf-8")
    tmp.replace(CATALOG_FILE)


def sync_seed_products() -> None:
    """Ensure starter catalog entries exist on first run once their seed images are present."""
    ensure_dirs()
    with _LOCK:
        items = _read_catalog()
        existing_ids = {item["id"] for item in items}
        changed = False
        now = time.time()
        for seed in SEED_PRODUCTS:
            if seed["id"] in existing_ids:
                continue
            src = UPLOADS_DIR / seed["image_file"]
            if not src.is_file():
                continue
            item = {
                "id": seed["id"],
                "name": seed["name"],
                "category": seed["category"],
                "metal": seed["metal"],
                "weight_g": seed["weight_g"],
                "price": seed["price"],
                "original_price": seed["original_price"],
                "rating": seed["rating"],
                "reviews": seed["reviews"],
                "badge": seed["badge"],
                "discount_text": seed["discount_text"],
                "delivery_text": seed["delivery_text"],
                "description": seed["description"],
                "image_file": seed["image_file"],
                "cutout_file": None,
                "model_file": None,
                "model_status": "queued",
                "model_error": None,
                "hook_x": 0.5,
                "hollow": False,
                "ring_detected": seed["category"] == "ring",
                "metal_color": "#e0b84c",
                "gem_color": "#7fd4f0",
                "created_at": now,
            }
            items.append(item)
            changed = True
        if changed:
            _write_catalog(items)


def _public_view(item: dict[str, Any]) -> dict[str, Any]:
    out = dict(item)
    out["image_url"] = f"/data/uploads/{item['image_file']}" if item.get("image_file") else None
    out["cutout_url"] = f"/data/cutouts/{item['cutout_file']}" if item.get("cutout_file") else None
    out["model_url"] = f"/data/models/{item['model_file']}" if item.get("model_file") else None
    return out


def list_products(
    *,
    category: str | None = None,
    metal: str | None = None,
    min_weight: float | None = None,
    max_weight: float | None = None,
    query: str | None = None,
    sort: str = "featured",
) -> list[dict[str, Any]]:
    sync_seed_products()
    with _LOCK:
        items = [_public_view(it) for it in _read_catalog()]

    if category and category != "all":
        items = [it for it in items if it.get("category") == category]
    if metal and metal != "all":
        items = [it for it in items if (it.get("metal") or "").lower() == metal.lower()]
    if min_weight is not None:
        items = [it for it in items if float(it.get("weight_g") or 0) >= min_weight]
    if max_weight is not None:
        items = [it for it in items if float(it.get("weight_g") or 0) <= max_weight]
    if query:
        q = query.strip().lower()
        items = [
            it for it in items
            if q in (it.get("name") or "").lower()
            or q in (it.get("category") or "").lower()
            or q in (it.get("metal") or "").lower()
            or q in (it.get("description") or "").lower()
        ]

    if sort == "price_asc":
        items.sort(key=lambda it: float(it.get("price") or 0))
    elif sort == "price_desc":
        items.sort(key=lambda it: float(it.get("price") or 0), reverse=True)
    elif sort == "newest":
        items.sort(key=lambda it: float(it.get("created_at") or 0), reverse=True)
    return items


def get_product(product_id: str) -> dict[str, Any] | None:
    with _LOCK:
        for it in _read_catalog():
            if it["id"] == product_id:
                return _public_view(it)
    return None


def _ext_for_filename(filename: str | None, content_type: str | None) -> str:
    if filename:
        suffix = Path(filename).suffix.lower()
        if suffix in (".png", ".jpg", ".jpeg", ".webp"):
            return suffix
    ct = (content_type or "").lower()
    if "png" in ct:
        return ".png"
    if "webp" in ct:
        return ".webp"
    return ".jpg"


def create_product(
    *,
    image_bytes: bytes,
    filename: str | None,
    content_type: str | None,
    name: str,
    category: str,
    price: int,
    original_price: int | None = None,
    metal: str = "Yellow Gold",
    weight_g: float = 3.0,
    badge: str = "SHIPS WITHIN 48 HOURS",
    discount_text: str = "100% OFF ON MAKING CHARGES",
    delivery_text: str = "Express Insured Delivery",
    description: str = "",
) -> dict[str, Any]:
    ensure_dirs()
    product_id = f"item-{uuid.uuid4().hex[:10]}"
    ext = _ext_for_filename(filename, content_type)
    image_file = f"{product_id}{ext}"
    (UPLOADS_DIR / image_file).write_bytes(image_bytes)

    orig = original_price if (original_price and original_price >= price) else int(round(price * 1.18))
    record: dict[str, Any] = {
        "id": product_id,
        "name": name.strip(),
        "category": category,
        "metal": metal.strip() or "Yellow Gold",
        "weight_g": round(float(weight_g), 2),
        "price": int(price),
        "original_price": int(orig),
        "rating": 5.0,
        "reviews": 0,
        "badge": badge.strip() or "VIRTUAL TRY-ON",
        "discount_text": discount_text.strip(),
        "delivery_text": delivery_text.strip() or "Express Insured Delivery",
        "description": description.strip(),
        "image_file": image_file,
        "cutout_file": None,
        "model_file": None,
        "model_status": "queued",
        "model_error": None,
        "hook_x": 0.5,
        "hollow": False,
        "ring_detected": False,
        "metal_color": "#e0b84c",
        "gem_color": "#7fd4f0",
        "created_at": time.time(),
    }

    with _LOCK:
        items = _read_catalog()
        items.insert(0, record)
        _write_catalog(items)
    return _public_view(record)


def update_product(product_id: str, updates: dict[str, Any]) -> dict[str, Any] | None:
    allowed = {
        "name", "category", "metal", "weight_g", "price", "original_price",
        "badge", "discount_text", "delivery_text", "description",
    }
    with _LOCK:
        items = _read_catalog()
        for it in items:
            if it["id"] == product_id:
                for k, v in updates.items():
                    if k in allowed and v is not None:
                        it[k] = v
                _write_catalog(items)
                return _public_view(it)
    return None


def delete_product(product_id: str) -> bool:
    with _LOCK:
        items = _read_catalog()
        kept = []
        removed = None
        for it in items:
            if it["id"] == product_id:
                removed = it
            else:
                kept.append(it)
        if removed is None:
            return False
        _write_catalog(kept)

    for folder, key in ((UPLOADS_DIR, "image_file"), (CUTOUTS_DIR, "cutout_file"), (MODELS_DIR, "model_file")):
        fname = removed.get(key)
        if fname:
            p = folder / fname
            if p.is_file():
                try:
                    p.unlink()
                except OSError:
                    pass
    return True


def _set_status(product_id: str, **fields: Any) -> None:
    with _LOCK:
        items = _read_catalog()
        for it in items:
            if it["id"] == product_id:
                it.update(fields)
                _write_catalog(items)
                return


def process_product_assets(product_id: str, settings: Settings) -> None:
    """Background task: create transparent cutout PNG + silent 3D GLB model for virtual try-on."""
    with _LOCK:
        if product_id in _PROCESSING_IDS:
            return
        _PROCESSING_IDS.add(product_id)

    try:
        product = get_product(product_id)
        if not product or not product.get("image_file"):
            return
        image_path = UPLOADS_DIR / product["image_file"]
        if not image_path.is_file():
            _set_status(product_id, model_status="failed", model_error="Source image missing")
            return

        _set_status(product_id, model_status="processing", model_error=None)
        image_bytes = image_path.read_bytes()
        category = product.get("category", "pendant")

        # 1) Generate crisp transparent cutout via local U2-Net ONNX
        prepare_mode = "ring" if category == "ring" else category
        cutout_bytes, meta = image_ops.prepare_jewellery(
            image_bytes,
            mode=prepare_mode,
            use_ai=True,
            remove_bg=True,
            model_path=settings.u2net_model_path,
        )
        cutout_file = f"{product_id}.png"
        (CUTOUTS_DIR / cutout_file).write_bytes(cutout_bytes)

        # 2) Build silent 3D GLB model in background (never clutters the shopper UI)
        glb_mode = "ringphoto" if category == "ring" else category
        glb_bytes = mesh_ops.build_glb_from_image(
            cutout_bytes,
            mode=glb_mode,
            thickness=1.0,
            use_ai=False,  # already cleanly cut out
            model_path=settings.u2net_model_path,
        )
        model_file = f"{product_id}.glb"
        (MODELS_DIR / model_file).write_bytes(glb_bytes)

        _set_status(
            product_id,
            cutout_file=cutout_file,
            model_file=model_file,
            model_status="ready",
            model_error=None,
            hook_x=meta.get("hook_x", 0.5),
            hollow=bool(meta.get("hollow", False)),
            ring_detected=bool(meta.get("ring_detected", False)),
            metal_color=meta.get("metal_color", "#e0b84c"),
            gem_color=meta.get("gem_color", "#7fd4f0"),
        )
    except Exception as exc:
        _set_status(product_id, model_status="failed", model_error=str(exc))
    finally:
        with _LOCK:
            _PROCESSING_IDS.discard(product_id)


def queue_unprocessed_products_async(settings: Settings) -> None:
    """Kick off background cutout + 3D GLB builds for any queued seed items on startup."""
    sync_seed_products()
    pending = [
        it["id"]
        for it in list_products()
        if it.get("model_status") in ("queued", "processing") or not it.get("model_file")
    ]
    if not pending:
        return

    def _worker() -> None:
        for pid in pending:
            process_product_assets(pid, settings)

    threading.Thread(target=_worker, daemon=True, name="aurum-bg-3d-builder").start()
