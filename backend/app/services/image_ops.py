"""Jewellery image segmentation, background removal, and geometric normalization.

Python port of `aurum/tryon/image.js`, `aurum/tryon/segment.js` (local U2-Net ONNX),
and `isolate()` from `aurum/index.html`, accelerated with NumPy, SciPy, Pillow, and ONNX Runtime.
"""

from __future__ import annotations

import io
import math
import threading
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image
from scipy import ndimage

try:
    import onnxruntime as ort
except ImportError:  # pragma: no cover - optional fallback
    ort = None  # type: ignore[assignment]

U2NET_SIZE = 320
_FOUR_CONN = np.array([[0, 1, 0], [1, 1, 1], [0, 1, 0]], dtype=np.uint8)

_SESSION_LOCK = threading.Lock()
_ORT_SESSIONS: dict[str, Any] = {}


def get_u2net_session(model_path: Path | None) -> Any | None:
    """Lazily load and cache the local U2-Net small ONNX session."""
    if ort is None or model_path is None or not Path(model_path).is_file():
        return None
    key = str(Path(model_path).resolve())
    with _SESSION_LOCK:
        if key not in _ORT_SESSIONS:
            providers = ["CPUExecutionProvider"]
            _ORT_SESSIONS[key] = ort.InferenceSession(key, providers=providers)
        return _ORT_SESSIONS[key]


def is_u2net_available(model_path: Path | None) -> bool:
    return ort is not None and model_path is not None and Path(model_path).is_file()


def _box_mean(arr: np.ndarray, radius: int) -> np.ndarray:
    size = 2 * radius + 1
    return ndimage.uniform_filter(arr.astype(np.float64), size=size, mode="nearest")


def _morph_open(mask: np.ndarray, radius: int) -> np.ndarray:
    k = 2 * radius + 1
    struct = np.ones((k, k), dtype=bool)
    return ndimage.binary_opening(mask.astype(bool), structure=struct)


def to_input(rgba: np.ndarray) -> np.ndarray:
    """Convert an (S, S, 4) uint8 RGBA image into normalized (1, 3, S, S) float32 NCHW tensor."""
    rgb = rgba[:, :, :3].astype(np.float32)
    peak = max(1.0, float(rgb.max()))
    norm = rgb / peak
    mean = np.array([0.485, 0.456, 0.406], dtype=np.float32)
    std = np.array([0.229, 0.224, 0.225], dtype=np.float32)
    chw = np.transpose((norm - mean) / std, (2, 0, 1))
    return chw[np.newaxis, :, :, :].astype(np.float32)


def to_alpha(scores: np.ndarray) -> np.ndarray:
    """Map U2-Net probability scores to uint8 alpha, dropping faint shadows/reflections."""
    flat = scores.astype(np.float32)
    lo = float(flat.min())
    hi = float(flat.max())
    span = (hi - lo) if (hi - lo) > 1e-12 else 1.0
    mapped = ((flat - lo) / span - 0.35) / 0.4 * 255.0
    return np.clip(mapped, 0, 255).astype(np.uint8)


def _border_indices_color(rgb: np.ndarray) -> np.ndarray:
    top = rgb[0, :, :]
    bottom = rgb[-1, :, :]
    left = rgb[:, 0, :]
    right = rgb[:, -1, :]
    return np.concatenate([top, bottom, left, right], axis=0)


def punch_hole(rgba: np.ndarray, original_rgb: np.ndarray) -> np.ndarray:
    """On a plain backdrop, clear enclosed backdrop patches showing through ring/chain openings."""
    out = rgba.copy()
    border = _border_indices_color(original_rgb)
    bg = np.median(border, axis=0)
    dist = np.linalg.norm(original_rgb.astype(np.float32) - bg.astype(np.float32), axis=2)

    border_dist = np.concatenate([dist[0, :], dist[-1, :], dist[:, 0], dist[:, -1]])
    if np.count_nonzero(border_dist <= 18.0) < border_dist.size * 0.9:
        return out  # Not a plain backdrop

    solid_count = int(np.count_nonzero(out[:, :, 3] > 40))
    if solid_count == 0:
        return out

    like = (out[:, :, 3] > 40) & (dist <= 14.0)
    labeled, num = ndimage.label(like, structure=_FOUR_CONN)
    if num == 0:
        return out
    counts = np.bincount(labeled.ravel())
    erase_ids = np.where(counts[1:] > solid_count * 0.02)[0] + 1
    if erase_ids.size > 0:
        out[np.isin(labeled, erase_ids), 3] = 0
    return out


def remove_background(rgba: np.ndarray, tolerance: float = 36.0) -> np.ndarray:
    """Flood-fill background removal from borders + large interior gaps, with softened edges."""
    out = rgba.copy()
    h, w, _ = out.shape
    n = h * w
    if np.count_nonzero(out[:, :, 3] < 250) > n * 0.02:
        return out  # Already transparent

    rgb = out[:, :, :3].astype(np.float32)
    border = _border_indices_color(rgb)
    bg = np.median(border, axis=0)
    diff = np.linalg.norm(rgb - bg, axis=2)

    within = diff <= tolerance
    labeled, num = ndimage.label(within, structure=_FOUR_CONN)
    if num == 0:
        return out

    # Border-touching components
    border_labels = np.unique(
        np.concatenate([labeled[0, :], labeled[-1, :], labeled[:, 0], labeled[:, -1]])
    )
    border_labels = border_labels[border_labels > 0]

    # Large enclosed interior gaps (inside rings and chains)
    counts = np.bincount(labeled.ravel())
    large_labels = np.where(counts[1:] > n * 0.005)[0] + 1

    erase_labels = np.union1d(border_labels, large_labels)
    if erase_labels.size == 0:
        return out

    erased_mask = np.isin(labeled, erase_labels)
    out[erased_mask, 3] = 0

    # Soften boundary pixels adjacent to erased background
    dilated = ndimage.binary_dilation(erased_mask, structure=_FOUR_CONN)
    edge_mask = dilated & (~erased_mask) & (out[:, :, 3] > 0)
    if np.any(edge_mask):
        soft_alpha = np.minimum(255.0, 255.0 * diff[edge_mask] / (tolerance * 2.0))
        out[edge_mask, 3] = np.clip(soft_alpha, 0, 255).astype(np.uint8)
    return out


def isolate_jewellery(rgba: np.ndarray) -> np.ndarray:
    """Advanced plain/stand background removal preserving bright white diamonds.

    Vectorized Python port of `isolate()` from `aurum/index.html`.
    """
    h, w, _ = rgba.shape
    n = h * w
    rgb = rgba[:, :, :3].astype(np.float64)
    lum = rgb.mean(axis=2)
    m1 = _box_mean(lum, 3)
    m2 = _box_mean(lum * lum, 3)
    sd = np.sqrt(np.maximum(0.0, m2 - m1 * m1))

    # Quantized 11x11x11 color histogram over the outer frame low-texture pixels
    r_q = np.clip((rgb[:, :, 0] // 24).astype(np.int32), 0, 10)
    g_q = np.clip((rgb[:, :, 1] // 24).astype(np.int32), 0, 10)
    b_q = np.clip((rgb[:, :, 2] // 24).astype(np.int32), 0, 10)
    keys = r_q * 121 + g_q * 11 + b_q

    yy, xx = np.ogrid[:h, :w]
    outer = (xx < w * 0.18) | (xx > w * 0.82) | (yy < h * 0.15) | (yy > h * 0.85)
    sample_mask = outer & (sd < 9.0)
    total = int(np.count_nonzero(sample_mask))
    if total == 0:
        return remove_background(rgba)

    hist = np.bincount(keys[sample_mask].ravel(), minlength=1331)
    active = hist > (total * 0.008)
    pal_3d = active.reshape((11, 11, 11))
    pal_dilated = ndimage.maximum_filter(pal_3d.astype(np.uint8), size=3).astype(bool).ravel()

    like = pal_dilated[keys] & (sd < 22.0)
    labeled, num = ndimage.label(like, structure=_FOUR_CONN)
    bg = np.zeros((h, w), dtype=bool)
    if num > 0:
        counts = np.bincount(labeled.ravel())
        border_ids = set(
            np.unique(np.concatenate([labeled[0, :], labeled[-1, :], labeled[:, 0], labeled[:, -1]])).tolist()
        )
        lum_sums = np.bincount(labeled.ravel(), weights=lum.ravel(), minlength=num + 1)
        sd_sums = np.bincount(labeled.ravel(), weights=sd.ravel(), minlength=num + 1)
        for cid in range(1, num + 1):
            c_len = int(counts[cid])
            if c_len <= 25:
                continue
            mean_lum = lum_sums[cid] / c_len
            mean_sd = sd_sums[cid] / c_len
            touches_edge = cid in border_ids
            # Preserve bright interior diamond patches on white backgrounds
            if mean_lum > 215.0 and not touches_edge and not (c_len > n * 0.01 and mean_sd < 8.0):
                continue
            bg |= labeled == cid

    fg = _morph_open(~bg, 1)
    thick = _morph_open(fg, 3)
    fg = fg & ~((~thick) & (lum < 115.0))  # Drop thin dim stand edges
    near = _box_mean(thick.astype(np.float64), 9)
    fg = fg & (near >= 0.001)  # Drop stray fragments far from solid body

    fg_lab, fg_num = ndimage.label(fg, structure=_FOUR_CONN)
    if fg_num == 0:
        return rgba.copy()
    fg_counts = np.bincount(fg_lab.ravel())
    max_len = int(fg_counts[1:].max())
    thick_counts = np.bincount(fg_lab.ravel(), weights=thick.astype(np.float64).ravel(), minlength=fg_num + 1)

    keep = np.zeros((h, w), dtype=bool)
    for cid in range(1, fg_num + 1):
        cl = int(fg_counts[cid])
        if cl > max_len * 0.05 and thick_counts[cid] > cl * 0.25:
            keep |= fg_lab == cid

    out = rgba.copy()
    out[~keep, 3] = 0
    return out


def _is_plain_backdrop(rgb: np.ndarray, tolerance: float = 22.0) -> bool:
    border = _border_indices_color(rgb)
    bg = np.median(border, axis=0)
    dist = np.linalg.norm(border.astype(np.float32) - bg.astype(np.float32), axis=1)
    return float(np.count_nonzero(dist <= tolerance)) >= border.shape[0] * 0.85


def cut_ai(rgba: np.ndarray, model_path: Path | None) -> tuple[np.ndarray, str]:
    """Segment jewellery: preserve fine chains on uniform studio backdrops, use U2-Net ONNX on complex scenes."""
    if np.count_nonzero(rgba[:, :, 3] < 128) > rgba.shape[0] * rgba.shape[1] * 0.01:
        return rgba.copy(), "existing-alpha"

    # Uniform studio backgrounds (solid black/white/grey): flood-fill keeps delicate necklace chains intact
    if _is_plain_backdrop(rgba[:, :, :3]):
        out = remove_background(rgba, tolerance=38.0)
        if np.count_nonzero(out[:, :, 3] > 40) >= rgba.shape[0] * rgba.shape[1] * 0.005:
            return out, "studio-floodfill"

    session = get_u2net_session(model_path)
    if session is None:
        return isolate_jewellery(rgba), "heuristic-isolate"

    h, w, _ = rgba.shape
    pil = Image.fromarray(rgba, mode="RGBA")
    small = pil.resize((U2NET_SIZE, U2NET_SIZE), Image.Resampling.LANCZOS)
    small_arr = np.asarray(small, dtype=np.uint8)
    tensor = to_input(small_arr)

    input_name = session.get_inputs()[0].name
    output_name = session.get_outputs()[0].name
    raw_out = session.run([output_name], {input_name: tensor})[0]
    scores = np.squeeze(raw_out)
    alpha_small = to_alpha(scores)

    alpha_full = np.asarray(
        Image.fromarray(alpha_small, mode="L").resize((w, h), Image.Resampling.BILINEAR),
        dtype=np.uint8,
    )
    out = rgba.copy()
    out[:, :, 3] = ((out[:, :, 3].astype(np.float32) * alpha_full.astype(np.float32)) / 255.0).astype(np.uint8)
    out = punch_hole(out, rgba[:, :, :3])

    # Fallback check if U2-Net dropped almost everything (e.g., synthetic flat drawing)
    if np.count_nonzero(out[:, :, 3] > 40) < h * w * 0.005:
        return isolate_jewellery(rgba), "heuristic-fallback"

    return out, "u2net-onnx"


def bounds(rgba: np.ndarray, x_from: int = 0, x_to: int | None = None) -> dict[str, int] | None:
    """Bounding box `{x, y, w, h}` of opaque pixels (alpha > 40) in `[x_from, x_to)`."""
    h, w, _ = rgba.shape
    end = w if x_to is None else min(w, x_to)
    start = max(0, x_from)
    if start >= end:
        return None
    sub = rgba[:, start:end, 3] > 40
    ys, xs = np.where(sub)
    if xs.size == 0:
        return None
    l = int(xs.min()) + start
    r = int(xs.max()) + start
    t = int(ys.min())
    b = int(ys.max())
    return {"x": l, "y": t, "w": r - l + 1, "h": b - t + 1}


def first_of_pair(rgba: np.ndarray) -> dict[str, int] | None:
    """Two earrings side by side: keep only the left one."""
    all_box = bounds(rgba)
    if not all_box:
        return None
    alpha = rgba[:, :, 3] > 40
    x0, y0, bw, bh = all_box["x"], all_box["y"], all_box["w"], all_box["h"]
    y1 = y0 + bh

    col_counts = alpha[y0:y1, x0 : x0 + bw].sum(axis=0)
    lo = int(math.floor(bw * 0.25))
    hi = int(math.ceil(bw * 0.75))
    for offset in range(lo, min(hi, bw)):
        if col_counts[offset] == 0:
            return bounds(rgba, x0, x0 + offset)

    if bw < bh * 0.8:
        return all_box

    lo2 = int(math.floor(bw * 0.35))
    hi2 = int(math.ceil(bw * 0.65))
    if lo2 < hi2:
        slice_counts = col_counts[lo2:hi2]
        min_idx = int(np.argmin(slice_counts))
        if int(slice_counts[min_idx]) < bh * 0.12:
            return bounds(rgba, x0, x0 + lo2 + min_idx)
    return all_box


def hook_x(rgba: np.ndarray, box: dict[str, int]) -> float:
    """Normalized x position [0..1] of the earring hook at the topmost pixels."""
    y_end = box["y"] + max(1, int(box["h"] * 0.04))
    sub = rgba[box["y"] : y_end, box["x"] : box["x"] + box["w"], 3] > 40
    _, xs = np.where(sub)
    if xs.size == 0:
        return 0.5
    return float(xs.mean() / box["w"])


def _keep_largest(rgba: np.ndarray) -> np.ndarray:
    out = rgba.copy()
    solid = out[:, :, 3] > 40
    labeled, num = ndimage.label(solid, structure=_FOUR_CONN)
    if num <= 1:
        return out
    counts = np.bincount(labeled.ravel())
    best = int(np.argmax(counts[1:])) + 1
    out[labeled != best, 3] = 0
    return out


def clean_ring(rgba: np.ndarray, tolerance: float = 36.0) -> np.ndarray:
    """Peel off a leftover rectangular backdrop/card around a ring, keeping the largest piece."""
    out = _keep_largest(rgba)
    b = bounds(out)
    if not b:
        return out
    x0, y0, bw, bh = b["x"], b["y"], b["w"], b["h"]
    x1, y1 = x0 + bw - 1, y0 + bh - 1

    rim_coords: list[tuple[int, int]] = []
    for x in range(x0, x0 + bw):
        rim_coords.append((y0, x))
        rim_coords.append((y1, x))
    for y in range(y0, y0 + bh):
        rim_coords.append((y, x0))
        rim_coords.append((y, x1))

    ys = np.array([p[0] for p in rim_coords])
    xs = np.array([p[1] for p in rim_coords])
    on_mask = out[ys, xs, 3] > 40
    if int(np.count_nonzero(on_mask)) >= len(rim_coords) * 0.6:
        on_rgb = out[ys[on_mask], xs[on_mask], :3].astype(np.float32)
        bg = np.median(on_rgb, axis=0)
        dist = np.linalg.norm(out[:, :, :3].astype(np.float32) - bg, axis=2)
        like = (out[:, :, 3] > 40) & (dist <= tolerance)
        labeled, num = ndimage.label(like, structure=_FOUR_CONN)
        if num > 0:
            rim_labels = np.unique(labeled[ys[on_mask], xs[on_mask]])
            rim_labels = rim_labels[rim_labels > 0]
            if rim_labels.size > 0:
                out[np.isin(labeled, rim_labels), 3] = 0

    return _keep_largest(out)


def _find_largest_hole(solid: np.ndarray) -> np.ndarray | None:
    """Return boolean mask of the largest enclosed hole (not touching image border)."""
    empty = ~solid
    labeled, num = ndimage.label(empty, structure=_FOUR_CONN)
    if num == 0:
        return None
    border_ids = set(
        np.unique(np.concatenate([labeled[0, :], labeled[-1, :], labeled[:, 0], labeled[:, -1]])).tolist()
    )
    counts = np.bincount(labeled.ravel())
    best_id = 0
    best_size = 0
    for cid in range(1, num + 1):
        if cid in border_ids:
            continue
        if int(counts[cid]) > best_size:
            best_size = int(counts[cid])
            best_id = cid
    if best_id == 0:
        return None
    return labeled == best_id


def straighten_angle(rgba: np.ndarray) -> float:
    """Angle in radians to level a ring photo so its stone head faces downwards (+y)."""
    solid = rgba[:, :, 3] > 40
    ys, xs = np.where(solid)
    m = xs.size
    if m == 0:
        return 0.0
    mx = float(xs.mean())
    my = float(ys.mean())

    hole = _find_largest_hole(solid)
    if hole is not None and int(np.count_nonzero(hole)) > m * 0.15:
        hys, hxs = np.where(hole)
        dx = mx - float(hxs.mean())
        dy = my - float(hys.mean())
        if math.hypot(dx, dy) < math.sqrt(m) * 0.08:
            return 0.0
        turn = math.pi / 2 - math.atan2(dy, dx)
        return math.atan2(math.sin(turn), math.cos(turn))

    dx = xs.astype(np.float64) - mx
    dy = ys.astype(np.float64) - my
    xx = float(np.sum(dx * dx))
    yy = float(np.sum(dy * dy))
    xy = float(np.sum(dx * dy))
    denom = xx + yy
    if denom <= 1e-12:
        return 0.0
    axis = 0.5 * math.atan2(2.0 * xy, xx - yy)
    spread = math.hypot(xx - yy, 2.0 * xy) / denom
    if spread > 0.35 or (spread > 0.2 and abs(axis) < 0.7):
        return -axis
    return 0.0


def front_only(rgba: np.ndarray) -> tuple[np.ndarray, dict[str, int] | None]:
    """Remove the back half of a ring band, keeping the front facing side.

    Returns `(updated_rgba, {'y': y, 'h': h} or None)`.
    """
    out = rgba.copy()
    all_box = bounds(out)
    if not all_box:
        return out, None

    solid = out[:, :, 3] > 40
    hole = _find_largest_hole(solid)

    def _trim_curve() -> tuple[np.ndarray, dict[str, int] | None]:
        shape = all_box["h"] / all_box["w"]
        if shape < 0.4 or shape > 0.85:
            return out, None
        left_x = round(all_box["x"] + all_box["w"] * 0.15)
        right_x = round(all_box["x"] + all_box["w"] * 0.85)
        lb = bounds(out, left_x, left_x + 1)
        rb = bounds(out, right_x, right_x + 1)
        sides = ((lb["h"] if lb else 0) + (rb["h"] if rb else 0)) / 2.0
        if sides < all_box["h"] * 0.35:
            return out, None
        for x in range(all_box["x"], all_box["x"] + all_box["w"]):
            cut = round(
                all_box["y"]
                + all_box["h"] * (0.18 + 0.15 * math.sin(math.pi * (x - all_box["x"]) / all_box["w"]))
            )
            out[:cut, x, 3] = 0
        rest = bounds(out)
        return out, ({"y": rest["y"], "h": rest["h"]} if rest else None)

    if hole is None:
        return _trim_curve()

    hys, hxs = np.where(hole)
    if abs(float(hxs.mean()) - (all_box["x"] + all_box["w"] / 2.0)) > all_box["w"] * 0.12:
        return out, None

    if hxs.size < all_box["w"] * all_box["h"] * 0.05:
        return _trim_curve()

    top = int(hys.min())
    bottom = int(hys.max())
    cut = round(bottom - (bottom - top) * 0.25)
    out[:cut, :, 3] = 0
    rest = bounds(out)
    return out, ({"y": rest["y"], "h": rest["h"]} if rest else None)


def detect_ring_opening(rgba: np.ndarray) -> dict[str, Any] | None:
    """Detect the central finger hole of a front-facing ring photo."""
    h, w, _ = rgba.shape
    solid = rgba[:, :, 3] > 40
    hole = _find_largest_hole(solid)
    if hole is None or int(np.count_nonzero(hole)) < h * w * 0.01:
        return None
    all_box = bounds(rgba)
    if not all_box:
        return None
    hys, hxs = np.where(hole)
    hole_w = int(hxs.max() - hxs.min())
    if hole_w < all_box["w"] * 0.45 or all_box["h"] > all_box["w"] * 1.15:
        return None
    return {
        "top": int(hys.min()),
        "bottom": int(hys.max()),
        "left": int(hxs.min()),
        "right": int(hxs.max()),
        "area_ratio": float(hys.size / (h * w)),
    }


def extract_dominant_colors(rgba: np.ndarray) -> dict[str, str]:
    """Estimate representative metal and centre gemstone hex colours from the cutout."""
    solid = rgba[:, :, 3] > 180
    if int(np.count_nonzero(solid)) < 20:
        return {"metal": "#e0b84c", "gem": "#7fd4f0"}
    rgb = rgba[solid, :3].astype(np.float32)
    mx = rgb.max(axis=1)
    mn = rgb.min(axis=1)
    sat = np.where(mx > 0, (mx - mn) / np.maximum(mx, 1.0), 0.0)

    # Warm gold detection
    warm = (rgb[:, 0] > rgb[:, 1]) & (rgb[:, 1] > rgb[:, 2]) & (rgb[:, 1] > rgb[:, 0] * 0.65) & ((rgb[:, 0] - rgb[:, 2]) > rgb[:, 0] * 0.25)
    if int(np.count_nonzero(warm)) > rgb.shape[0] * 0.12:
        picked = rgb[warm]
        lum = picked.sum(axis=1)
        metal_rgb = picked[np.argsort(lum)[int(len(picked) * 0.6)]]
    else:
        neutral = sat < 0.22
        picked = rgb[neutral] if np.count_nonzero(neutral) > 20 else rgb
        lum = picked.sum(axis=1)
        metal_rgb = picked[np.argsort(lum)[int(len(picked) * 0.55)]]

    # Coloured gem detection (excluding warm gold)
    gem_mask = (mx > 60) & (sat > 0.35) & ((rgb[:, 2] > rgb[:, 1] * 0.95) | (rgb[:, 1] > rgb[:, 0] * 1.25) | ((rgb[:, 0] > 140) & (rgb[:, 2] > rgb[:, 1] * 1.15)))
    if int(np.count_nonzero(gem_mask)) > 25:
        gem_rgb = rgb[gem_mask].mean(axis=0)
    else:
        gem_rgb = np.array([224.0, 240.0, 255.0], dtype=np.float32)

    def to_hex(c: np.ndarray) -> str:
        return "#{:02x}{:02x}{:02x}".format(
            int(np.clip(round(float(c[0])), 0, 255)),
            int(np.clip(round(float(c[1])), 0, 255)),
            int(np.clip(round(float(c[2])), 0, 255)),
        )

    return {"metal": to_hex(metal_rgb), "gem": to_hex(gem_rgb)}


def load_rgba(image_bytes: bytes, max_side: int = 1024) -> np.ndarray:
    """Decode uploaded image bytes into an RGBA uint8 array, capping max side length."""
    with Image.open(io.BytesIO(image_bytes)) as img:
        img = img.convert("RGBA")
        w, h = img.size
        scale = min(1.0, max_side / max(w, h, 1))
        if scale < 1.0:
            img = img.resize((max(1, round(w * scale)), max(1, round(h * scale))), Image.Resampling.LANCZOS)
        return np.asarray(img, dtype=np.uint8).copy()


def encode_png(rgba: np.ndarray) -> bytes:
    buf = io.BytesIO()
    Image.fromarray(rgba, mode="RGBA").save(buf, format="PNG", optimize=False)
    return buf.getvalue()


def cutout_image(
    image_bytes: bytes,
    use_ai: bool = True,
    model_path: Path | None = None,
    max_side: int = 1200,
) -> tuple[bytes, dict[str, Any]]:
    """Produce a clean transparent PNG cutout and colour/geometry metadata."""
    rgba = load_rgba(image_bytes, max_side=max_side)
    if use_ai:
        cut, method = cut_ai(rgba, model_path)
    else:
        already = np.count_nonzero(rgba[:, :, 3] < 128) > rgba.shape[0] * rgba.shape[1] * 0.01
        if already:
            cut, method = rgba, "existing-alpha"
        else:
            cut, method = isolate_jewellery(rgba), "heuristic-isolate"

    colors = extract_dominant_colors(cut)
    ring_info = detect_ring_opening(cut)
    return encode_png(cut), {
        "method": method,
        "width": int(cut.shape[1]),
        "height": int(cut.shape[0]),
        "ring_detected": ring_info is not None,
        "metal_color": colors["metal"],
        "gem_color": colors["gem"],
    }


def prepare_jewellery(
    image_bytes: bytes,
    mode: str = "photo",
    use_ai: bool = True,
    remove_bg: bool = True,
    extra_turn_deg: float = 0.0,
    trim_front_only: bool = False,
    model_path: Path | None = None,
    max_side: int = 1000,
) -> tuple[bytes, dict[str, Any]]:
    """Full preparation pipeline: cutout -> clean -> split earrings / straighten ring -> crop."""
    rgba = load_rgba(image_bytes, max_side=max_side)
    method = "none"
    if remove_bg:
        if use_ai:
            rgba, method = cut_ai(rgba, model_path)
        else:
            already = np.count_nonzero(rgba[:, :, 3] < 128) > rgba.shape[0] * rgba.shape[1] * 0.01
            if already:
                method = "existing-alpha"
            else:
                rgba = isolate_jewellery(rgba)
                method = "heuristic-isolate"

    if mode in ("ring", "ringphoto", "bracelet"):
        rgba = clean_ring(rgba)

    box = first_of_pair(rgba) if mode == "earrings" else bounds(rgba)
    if box is None:
        raise ValueError("No jewellery found in that image. Try a plain or transparent background.")

    rotated_deg = 0.0
    if mode in ("ring", "ringphoto", "bracelet"):
        angle_rad = straighten_angle(rgba) + math.radians(extra_turn_deg)
        if abs(angle_rad) > 0.07:
            rotated_deg = math.degrees(angle_rad)
            pil = Image.fromarray(rgba, mode="RGBA").rotate(
                -rotated_deg, resample=Image.Resampling.BICUBIC, expand=True
            )
            rgba = np.asarray(pil, dtype=np.uint8).copy()
            box = bounds(rgba)
            if box is None:
                raise ValueError("No jewellery remained after straightening.")

    if trim_front_only and mode in ("ring", "ringphoto"):
        rgba, rows = front_only(rgba)
        if rows:
            box = bounds(rgba) or box

    cropped = rgba[box["y"] : box["y"] + box["h"], box["x"] : box["x"] + box["w"], :].copy()
    cy, cx = cropped.shape[0] // 2, cropped.shape[1] // 2
    hollow = bool(cropped[cy, cx, 3] < 40)
    hx = hook_x(rgba, box)
    colors = extract_dominant_colors(cropped)
    ring_info = detect_ring_opening(cropped)

    return encode_png(cropped), {
        "method": method,
        "mode": mode,
        "width": int(cropped.shape[1]),
        "height": int(cropped.shape[0]),
        "hollow": hollow,
        "hook_x": round(hx, 4),
        "rotated_deg": round(rotated_deg, 2),
        "ring_detected": ring_info is not None,
        "metal_color": colors["metal"],
        "gem_color": colors["gem"],
    }
