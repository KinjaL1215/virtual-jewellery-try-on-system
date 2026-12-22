from pathlib import Path
from PIL import Image
from rembg import remove, new_session

_session = None

def process_necklace(input_path: str | Path, output_path: str | Path) -> dict:
    """Remove the photo background and create a centered transparent necklace PNG."""
    global _session

    input_path = Path(input_path)
    output_path = Path(output_path)
    if not input_path.is_file():
        raise FileNotFoundError(f"Input image not found: {input_path}")

    output_path.parent.mkdir(parents=True, exist_ok=True)

    if _session is None:
        _session = new_session("u2net")

    with Image.open(input_path) as source:
        original = source.convert("RGBA")

    result = remove(original, session=_session).convert("RGBA")
    bbox = result.getchannel("A").getbbox()
    if bbox is None:
        raise ValueError("No foreground detected. Try a clearer product photo.")

    # Keep a small margin around the necklace.
    left, top, right, bottom = bbox
    pad = max(8, int(max(right - left, bottom - top) * 0.025))
    bbox = (
        max(0, left - pad),
        max(0, top - pad),
        min(result.width, right + pad),
        min(result.height, bottom + pad),
    )
    cropped = result.crop(bbox)

    # Fit the whole necklace into a transparent 1024x1024 canvas.
    cropped.thumbnail((900, 900), Image.Resampling.LANCZOS)
    canvas = Image.new("RGBA", (1024, 1024), (0, 0, 0, 0))
    x = (1024 - cropped.width) // 2
    y = (1024 - cropped.height) // 2
    canvas.alpha_composite(cropped, (x, y))
    canvas.save(output_path, "PNG")

    return {
        "filename": output_path.name,
        "width": canvas.width,
        "height": canvas.height,
        "url": f"/generated/{output_path.name}",
    }
