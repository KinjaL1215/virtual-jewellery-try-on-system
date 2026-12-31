"""Server-side image-to-3D relief & jewellery GLB builder using NumPy, SciPy, and Trimesh."""

from __future__ import annotations

import math
from pathlib import Path

import numpy as np
import trimesh
from PIL import Image
from scipy import ndimage

from app.services.image_ops import cut_ai, extract_dominant_colors, isolate_jewellery, load_rgba


def _hex_to_rgb(hex_color: str) -> tuple[int, int, int]:
    h = hex_color.lstrip("#")
    if len(h) != 6:
        return (224, 184, 76)
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16))


def _build_relief_mesh(
    rgba: np.ndarray,
    grid_max: int = 160,
    thickness: float = 1.0,
    curve_neck: bool = False,
) -> trimesh.Trimesh:
    """Build a watertight front+back relief mesh with vertex colours from an RGBA cutout."""
    h0, w0, _ = rgba.shape
    scale = min(1.0, grid_max / max(h0, w0, 1))
    w = max(8, round(w0 * scale))
    h = max(8, round(h0 * scale))
    small = np.asarray(
        Image.fromarray(rgba, mode="RGBA").resize((w, h), Image.Resampling.LANCZOS),
        dtype=np.uint8,
    )

    on = small[:, :, 3] > 64
    if not np.any(on):
        raise ValueError("No jewellery silhouette detected to build a 3D mesh.")

    dist = ndimage.distance_transform_edt(on)
    max_d = max(1.0, float(dist.max()))
    lum = small[:, :, :3].mean(axis=2) / 255.0

    # Smooth height field combining distance from edge + subtle luminance relief
    height_map = np.zeros((h, w), dtype=np.float32)
    height_map[on] = (
        np.minimum(np.sqrt(dist[on] / max_d) * 0.16, 0.14) + lum[on] * 0.045
    ) * float(thickness)

    cell_scale = 2.6 / max(w, h)
    ys_grid, xs_grid = np.mgrid[0:h, 0:w]
    vx = (xs_grid - (w - 1) / 2.0) * cell_scale
    vy = ((h - 1) / 2.0 - ys_grid) * cell_scale

    z_front = height_map
    z_back = -height_map * 0.65
    if curve_neck:
        bend = -0.32 * (vx ** 2)
        z_front = z_front + bend
        z_back = z_back + bend

    # Build vertex indices for front & back surfaces
    idx_grid = np.full((h, w), -1, dtype=np.int32)
    active_pts = np.argwhere(on)
    idx_grid[on] = np.arange(active_pts.shape[0], dtype=np.int32)
    n_front = active_pts.shape[0]

    front_verts = np.stack([vx[on], vy[on], z_front[on]], axis=1)
    back_verts = np.stack([vx[on], vy[on], z_back[on]], axis=1)
    vertices = np.concatenate([front_verts, back_verts], axis=0).astype(np.float32)

    # Vertex colors: preserve photo colors on front, metal tone on back
    colors_front = np.full((n_front, 4), 255, dtype=np.uint8)
    colors_front[:, :3] = small[on, :3]
    metal_hex = extract_dominant_colors(small)["metal"]
    mr, mg, mb = _hex_to_rgb(metal_hex)
    colors_back = np.tile(np.array([mr, mg, mb, 255], dtype=np.uint8), (n_front, 1))
    vertex_colors = np.concatenate([colors_front, colors_back], axis=0)

    # Build quads where all 4 corners are active
    i00 = idx_grid[:-1, :-1]
    i10 = idx_grid[:-1, 1:]
    i01 = idx_grid[1:, :-1]
    i11 = idx_grid[1:, 1:]
    valid = (i00 >= 0) & (i10 >= 0) & (i01 >= 0) & (i11 >= 0)
    a = i00[valid]
    b = i01[valid]
    c = i11[valid]
    d = i10[valid]

    front_faces = np.concatenate(
        [np.stack([a, b, c], axis=1), np.stack([a, c, d], axis=1)],
        axis=0,
    )
    back_faces = np.concatenate(
        [
            np.stack([a + n_front, c + n_front, b + n_front], axis=1),
            np.stack([a + n_front, d + n_front, c + n_front], axis=1),
        ],
        axis=0,
    )

    # Stitch boundary edges between front and back for clean solid sides
    side_faces: list[list[int]] = []
    # Horizontal edges
    for r in range(h - 1):
        for col in range(w - 1):
            p0 = int(idx_grid[r, col])
            p1 = int(idx_grid[r, col + 1])
            if p0 >= 0 and p1 >= 0:
                up = (r > 0 and idx_grid[r - 1, col] >= 0 and idx_grid[r - 1, col + 1] >= 0)
                dn = (idx_grid[r + 1, col] >= 0 and idx_grid[r + 1, col + 1] >= 0)
                if up != dn:
                    side_faces.append([p0, p1, p1 + n_front])
                    side_faces.append([p0, p1 + n_front, p0 + n_front])
    # Vertical edges
    for r in range(h - 1):
        for col in range(w - 1):
            p0 = int(idx_grid[r, col])
            p1 = int(idx_grid[r + 1, col])
            if p0 >= 0 and p1 >= 0:
                lf = (col > 0 and idx_grid[r, col - 1] >= 0 and idx_grid[r + 1, col - 1] >= 0)
                rt = (idx_grid[r, col + 1] >= 0 and idx_grid[r + 1, col + 1] >= 0)
                if lf != rt:
                    side_faces.append([p0, p0 + n_front, p1 + n_front])
                    side_faces.append([p0, p1 + n_front, p1])

    all_faces = [front_faces, back_faces]
    if side_faces:
        all_faces.append(np.array(side_faces, dtype=np.int32))
    faces = np.concatenate(all_faces, axis=0)

    mesh = trimesh.Trimesh(vertices=vertices, faces=faces, vertex_colors=vertex_colors, process=False)
    mesh.fix_normals()
    return mesh


def build_glb_from_image(
    image_bytes: bytes,
    mode: str = "pendant",
    thickness: float = 1.0,
    use_ai: bool = True,
    model_path: Path | None = None,
) -> bytes:
    """Convert an uploaded jewellery image into a binary GLB 3D model."""
    rgba = load_rgba(image_bytes, max_side=800)
    if use_ai:
        rgba, _ = cut_ai(rgba, model_path)
    else:
        rgba = isolate_jewellery(rgba)

    colors = extract_dominant_colors(rgba)
    metal_rgba = (*_hex_to_rgb(colors["metal"]), 255)
    scene = trimesh.Scene()

    if mode == "earrings":
        left = _build_relief_mesh(rgba, grid_max=120, thickness=thickness)
        left.apply_scale(0.55)
        left.apply_translation([-0.9, -0.15, 0.0])
        right = left.copy()
        right.apply_translation([1.8, 0.0, 0.0])
        scene.add_geometry(left, node_name="LeftEarring")
        scene.add_geometry(right, node_name="RightEarring")
        for name, x in (("LeftHook", -0.9), ("RightHook", 0.9)):
            hook = trimesh.creation.torus(major_radius=0.14, minor_radius=0.024, major_sections=32, minor_sections=12)
            hook.visual.vertex_colors = np.tile(metal_rgba, (len(hook.vertices), 1))
            hook.apply_translation([x, 0.65, 0.0])
            scene.add_geometry(hook, node_name=name)
    elif mode == "bracelet":
        band = trimesh.creation.torus(major_radius=1.35, minor_radius=0.09, major_sections=64, minor_sections=16)
        band.visual.vertex_colors = np.tile(metal_rgba, (len(band.vertices), 1))
        rot = trimesh.transformations.rotation_matrix(math.radians(65), [1, 0, 0])
        band.apply_transform(rot)
        art = _build_relief_mesh(rgba, grid_max=120, thickness=thickness)
        art.apply_scale(0.38)
        art.apply_translation([0.0, -0.56, 1.24])
        scene.add_geometry(band, node_name="BraceletBand")
        scene.add_geometry(art, node_name="BraceletCharm")
    elif mode in ("ring", "ringphoto"):
        art = _build_relief_mesh(rgba, grid_max=130, thickness=thickness)
        art.apply_scale(0.45)
        art.apply_translation([0.0, 0.0, 0.95])
        band = trimesh.creation.torus(major_radius=0.92, minor_radius=0.11, major_sections=72, minor_sections=20)
        band.visual.vertex_colors = np.tile(metal_rgba, (len(band.vertices), 1))
        rot = trimesh.transformations.rotation_matrix(math.radians(90), [1, 0, 0])
        band.apply_transform(rot)
        scene.add_geometry(band, node_name="RingBand")
        scene.add_geometry(art, node_name="RingHead")
    else:
        art = _build_relief_mesh(rgba, grid_max=140, thickness=thickness, curve_neck=(mode == "necklace"))
        scene.add_geometry(art, node_name="JewelleryPiece")
        if mode == "pendant":
            top_y = float(art.bounds[1][1])
            bail = trimesh.creation.torus(major_radius=0.14, minor_radius=0.032, major_sections=32, minor_sections=12)
            bail.visual.vertex_colors = np.tile(metal_rgba, (len(bail.vertices), 1))
            bail.apply_translation([0.0, top_y + 0.1, 0.0])
            scene.add_geometry(bail, node_name="Bail")

    glb_bytes = scene.export(file_type="glb")
    if isinstance(glb_bytes, bytes):
        return glb_bytes
    raise RuntimeError("Unexpected export format from Trimesh.")
