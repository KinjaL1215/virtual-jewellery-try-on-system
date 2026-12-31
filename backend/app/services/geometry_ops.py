"""Pure placement math for ring, bracelet, earrings, and necklace virtual try-on.

Direct Python port of `aurum/tryon/geometry.js`.
Inputs are landmark dicts/sequences with pixel coordinates `{x, y}` (and optional `visibility`).
"""

from __future__ import annotations

import math
from typing import Any, Mapping, Sequence

FINGERS: dict[str, tuple[int, int]] = {
    "thumb": (2, 3),
    "index": (5, 6),
    "middle": (9, 10),
    "ring": (13, 14),
    "little": (17, 18),
}


def _xy(pt: Mapping[str, Any]) -> tuple[float, float]:
    return float(pt["x"]), float(pt["y"])


def _dist(a: Mapping[str, Any], b: Mapping[str, Any]) -> float:
    ax, ay = _xy(a)
    bx, by = _xy(b)
    return math.hypot(ax - bx, ay - by)


def _lerp(a: Mapping[str, Any], b: Mapping[str, Any], t: float) -> dict[str, float]:
    ax, ay = _xy(a)
    bx, by = _xy(b)
    return {"x": ax + (bx - ax) * t, "y": ay + (by - ay) * t}


def _along(a: Mapping[str, Any], b: Mapping[str, Any]) -> float:
    """Rotation turning drawing's 'down' (+y) onto direction a -> b."""
    ax, ay = _xy(a)
    bx, by = _xy(b)
    return math.atan2(by - ay, bx - ax) - math.pi / 2


def _finger_width(hand: Sequence[Mapping[str, Any]], finger: str, joint: int) -> float:
    palm = _dist(hand[5], hand[17])
    near = [] if finger == "thumb" else [i for i in (6, 10, 14, 18) if i != joint and abs(i - joint) == 4]
    candidates = [palm * 0.34]
    for i in near:
        d = _dist(hand[i], hand[joint])
        candidates.append(d if d else float("inf"))
    return min(candidates)


def ring(hand: Sequence[Mapping[str, Any]], finger: str = "ring") -> list[dict[str, Any]]:
    if finger not in FINGERS:
        raise ValueError(f"Unknown finger '{finger}'. Choose from: {', '.join(FINGERS)}")
    a, b = FINGERS[finger]
    scale = {"thumb": 1.2, "little": 0.82}.get(finger, 1.0)
    pos = _lerp(hand[a], hand[b], 0.5)
    return [{
        "key": "ring",
        "x": pos["x"],
        "y": pos["y"],
        "angle": _along(hand[b], hand[a]),
        "size": _finger_width(hand, finger, b) * scale,
    }]


def bracelet(hand: Sequence[Mapping[str, Any]]) -> list[dict[str, Any]]:
    hand_len = _dist(hand[0], hand[9])
    pos = _lerp(hand[0], hand[9], -0.18)
    return [{
        "key": "bracelet",
        "x": pos["x"],
        "y": pos["y"],
        "angle": _along(hand[9], hand[0]),
        "size": max(_dist(hand[5], hand[17]), hand_len * 0.6) * 0.95,
    }]


def earrings(face: Sequence[Mapping[str, Any]]) -> list[dict[str, Any]]:
    width = _dist(face[234], face[454])
    sides = (("left", 234, 132, 454), ("right", 454, 361, 234))
    out_anchors: list[dict[str, Any]] = []
    for key, top, low, other in sides:
        # Hide the ear turned away from the camera
        if _dist(face[1], face[top]) < _dist(face[1], face[other]) * 0.55:
            continue
        p = _lerp(face[top], face[low], 0.7)
        out = _lerp(face[other], face[top], 1.035)
        out_anchors.append({
            "key": key,
            "x": p["x"] + out["x"] - float(face[top]["x"]),
            "y": p["y"],
            "angle": 0.0,
            "size": width * 0.13,
        })
    return out_anchors


def necklace(
    face: Sequence[Mapping[str, Any]],
    pose: Sequence[Mapping[str, Any]] | None = None,
) -> list[dict[str, Any]]:
    chin = face[152]
    width = _dist(face[234], face[454])
    height = _dist(face[10], chin)
    pos = {"x": float(chin["x"]), "y": float(chin["y"]) + height * 0.32}
    angle = 0.0
    if pose and len(pose) > 12:
        left, right = pose[11], pose[12]
        if float(left.get("visibility", 1.0)) > 0.5 and float(right.get("visibility", 1.0)) > 0.5:
            mid = _lerp(left, right, 0.5)
            if mid["y"] > float(chin["y"]):
                pos = {
                    "x": _lerp(chin, mid, 0.5)["x"],
                    "y": float(chin["y"]) + (mid["y"] - float(chin["y"])) * 0.7,
                }
            angle = math.atan2(
                float(left["y"]) - float(right["y"]),
                float(left["x"]) - float(right["x"]),
            )
    return [{
        "key": "neck",
        "x": pos["x"],
        "y": pos["y"],
        "angle": angle,
        "size": width * 0.72,
    }]


def smooth(prev: Mapping[str, Any] | None, nxt: Mapping[str, Any], k: float = 0.45) -> dict[str, Any]:
    if not prev:
        return dict(nxt)
    turn = math.atan2(
        math.sin(float(nxt["angle"]) - float(prev["angle"])),
        math.cos(float(nxt["angle"]) - float(prev["angle"])),
    )

    def mix(name: str) -> float:
        return float(prev[name]) + (float(nxt[name]) - float(prev[name])) * k

    out = dict(nxt)
    out.update({
        "x": mix("x"),
        "y": mix("y"),
        "size": mix("size"),
        "angle": float(prev["angle"]) + turn * k,
    })
    return out
