import io
import json
import math
from typing import Any

from PIL import Image, ImageFilter, ImageOps

FINGER_GEOMETRY = {
    "index": {"mcp": 5, "pip": 6, "neighbors": [9], "palm_ratio": 0.215, "neighbor_ratio": 0.72, "position": 0.34},
    "middle": {"mcp": 9, "pip": 10, "neighbors": [5, 13], "palm_ratio": 0.222, "neighbor_ratio": 0.78, "position": 0.32},
    "ring": {"mcp": 13, "pip": 14, "neighbors": [9, 17], "palm_ratio": 0.205, "neighbor_ratio": 0.75, "position": 0.30},
    "pinky": {"mcp": 17, "pip": 18, "neighbors": [13], "palm_ratio": 0.178, "neighbor_ratio": 0.66, "position": 0.32},
}
MAX_IMAGE_PIXELS = 25_000_000
RING_OUTER_WIDTH_RATIO = 1.16


def _read_image(data: bytes, label: str, expected_format: str | None = None) -> Image.Image:
    try:
        with Image.open(io.BytesIO(data)) as image:
            if expected_format and image.format != expected_format:
                raise ValueError(f"{label} must be a {expected_format} image.")
            if image.width * image.height > MAX_IMAGE_PIXELS:
                raise ValueError(f"{label} must be no larger than 25 megapixels.")
            image.load()
            return ImageOps.exif_transpose(image).copy()
    except (OSError, Image.DecompressionBombError) as exc:
        raise ValueError(f"{label} is not a valid or supported image.") from exc


def _parse_landmarks(landmarks_json: str) -> list[tuple[float, float]]:
    try:
        raw: Any = json.loads(landmarks_json)
    except json.JSONDecodeError as exc:
        raise ValueError("Hand landmarks must be valid JSON.") from exc
    if not isinstance(raw, list) or len(raw) != 21:
        raise ValueError("Exactly 21 MediaPipe hand landmarks are required.")

    points = []
    for point in raw:
        if isinstance(point, dict):
            x, y = point.get("x"), point.get("y")
        elif isinstance(point, list) and len(point) >= 2:
            x, y = point[0], point[1]
        else:
            raise ValueError("Each hand landmark must contain normalized x and y coordinates.")
        if (
            isinstance(x, bool)
            or isinstance(y, bool)
            or not isinstance(x, (int, float))
            or not isinstance(y, (int, float))
            or not math.isfinite(x)
            or not math.isfinite(y)
            or x < 0
            or x > 1
            or y < 0
            or y > 1
        ):
            raise ValueError("Hand landmark coordinates must be finite values between 0 and 1.")
        points.append((float(x), float(y)))
    return points


def _parse_finger_geometry(
    geometry_json: str,
    selected_finger: str,
) -> tuple[float, float, float, float, float]:
    try:
        geometry: Any = json.loads(geometry_json)
    except json.JSONDecodeError as exc:
        raise ValueError("Measured finger geometry must be valid JSON.") from exc
    if not isinstance(geometry, dict) or geometry.get("finger_id") != selected_finger:
        raise ValueError("Measured finger geometry does not match the selected finger.")

    center = geometry.get("center")
    axis = geometry.get("axis")
    width_ratio = geometry.get("width_ratio")
    if not isinstance(center, dict) or not isinstance(axis, dict):
        raise ValueError("Measured finger geometry needs a center and finger axis.")
    values = (center.get("x"), center.get("y"), axis.get("x"), axis.get("y"), width_ratio)
    if any(
        isinstance(value, bool)
        or not isinstance(value, (int, float))
        or not math.isfinite(value)
        for value in values
    ):
        raise ValueError("Measured finger geometry must contain finite numeric values.")

    center_x, center_y, axis_x, axis_y, width_ratio = (float(value) for value in values)
    axis_length = math.hypot(axis_x, axis_y)
    if not 0 <= center_x <= 1 or not 0 <= center_y <= 1:
        raise ValueError("Measured ring center must be within the hand image.")
    if axis_length < 0.5:
        raise ValueError("Measured finger axis is too short.")
    if not 0.002 <= width_ratio <= 0.25:
        raise ValueError("Measured finger width is outside the supported range.")
    return (
        center_x,
        center_y,
        axis_x / axis_length,
        axis_y / axis_length,
        width_ratio,
    )


def process_ring_try_on(
    hand_bytes: bytes,
    ring_bytes: bytes,
    selected_finger: str,
    landmarks_json: str,
    manual_scale: float = 1.0,
    position_offset: float = 0.0,
    finger_geometry_json: str | None = None,
) -> bytes:
    """Place an unchanged transparent ring PNG using normalized MediaPipe landmarks."""
    geometry = FINGER_GEOMETRY.get(selected_finger)
    if geometry is None:
        raise ValueError("Select the index, middle, ring, or pinky finger.")
    if not math.isfinite(manual_scale) or not 0.7 <= manual_scale <= 1.35:
        raise ValueError("Ring scale must be between 0.7 and 1.35.")
    if not math.isfinite(position_offset) or not -0.15 <= position_offset <= 0.22:
        raise ValueError("Ring position offset must be between -0.15 and 0.22.")

    hand = _read_image(hand_bytes, "Hand image").convert("RGBA")
    ring = _read_image(ring_bytes, "Ring image", "PNG").convert("RGBA")
    landmarks = _parse_landmarks(landmarks_json)

    alpha = ring.getchannel("A")
    bbox = alpha.getbbox()
    if bbox is None:
        raise ValueError("The ring PNG is fully transparent.")
    if alpha.getextrema() == (255, 255):
        raise ValueError("The ring PNG needs a transparent background.")
    ring = ring.crop(bbox)

    width, height = hand.size
    mcp_index = geometry["mcp"]
    pip_index = geometry["pip"]
    mcp = (landmarks[mcp_index][0] * width, landmarks[mcp_index][1] * height)
    pip = (landmarks[pip_index][0] * width, landmarks[pip_index][1] * height)
    wrist = (landmarks[0][0] * width, landmarks[0][1] * height)
    middle_mcp = (landmarks[9][0] * width, landmarks[9][1] * height)

    if finger_geometry_json:
        center_x, center_y, axis_x, axis_y, width_ratio = _parse_finger_geometry(
            finger_geometry_json,
            selected_finger,
        )
        center = (center_x * width, center_y * height)
        proximal_length = 1.0
        finger_width = width * width_ratio * manual_scale
    else:
        axis_x = pip[0] - mcp[0]
        axis_y = pip[1] - mcp[1]
        proximal_length = math.hypot(axis_x, axis_y)
        palm_length = math.hypot(middle_mcp[0] - wrist[0], middle_mcp[1] - wrist[1])
        if proximal_length < min(width, height) * 0.025 or palm_length < min(width, height) * 0.06:
            raise ValueError("The selected finger landmarks are too close together for reliable placement.")

        center_t = max(0.18, min(0.62, geometry["position"] + position_offset))
        center = (mcp[0] + axis_x * center_t, mcp[1] + axis_y * center_t)
        palm_width = palm_length * geometry["palm_ratio"]
        neighbor_widths = [
            math.hypot(
                (landmarks[index][0] - landmarks[mcp_index][0]) * width,
                (landmarks[index][1] - landmarks[mcp_index][1]) * height,
            )
            * geometry["neighbor_ratio"]
            for index in geometry["neighbors"]
        ]
        neighbor_width = sum(neighbor_widths) / len(neighbor_widths)
        finger_width = (palm_width * 0.45 + neighbor_width * 0.55) * manual_scale
    if finger_width < 2:
        raise ValueError("Could not estimate a usable width for the selected finger.")

    target_width = max(2, round(finger_width * RING_OUTER_WIDTH_RATIO))
    resize_ratio = target_width / ring.width
    target_height = max(1, round(ring.height * resize_ratio))
    ring = ring.resize((target_width, target_height), Image.Resampling.LANCZOS)

    finger_angle = math.atan2(axis_y, axis_x)
    ring_angle = finger_angle + math.pi / 2
    ring = ring.rotate(
        -math.degrees(ring_angle),
        resample=Image.Resampling.BICUBIC,
        expand=True,
    )
    left = round(center[0] - ring.width / 2)
    top = round(center[1] - ring.height / 2)
    if left < 0 or top < 0 or left + ring.width > width or top + ring.height > height:
        raise ValueError("The selected finger or ring is too close to the image edge.")

    shadow_alpha = ring.getchannel("A").filter(
        ImageFilter.GaussianBlur(radius=max(1, finger_width * 0.035))
    )
    shadow_alpha = shadow_alpha.point(lambda value: round(value * 0.24))
    shadow = Image.new("RGBA", ring.size, (25, 16, 12, 0))
    shadow.putalpha(shadow_alpha)
    shadow_offset = (
        round(axis_x / proximal_length * finger_width * 0.035),
        round(axis_y / proximal_length * finger_width * 0.035),
    )
    hand.alpha_composite(
        shadow,
        (left + shadow_offset[0], top + shadow_offset[1]),
    )
    hand.alpha_composite(ring, (left, top))

    output = io.BytesIO()
    hand.save(output, format="PNG", optimize=True)
    return output.getvalue()
