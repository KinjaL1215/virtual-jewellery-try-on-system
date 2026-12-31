"""Async proxy client for the optional Tripo AI v3 image-to-3D API."""

from __future__ import annotations

from typing import Any

import httpx

from app.config import Settings


class TripoError(RuntimeError):
    def __init__(self, message: str, status_code: int = 502) -> None:
        super().__init__(message)
        self.status_code = status_code


def _require_key(settings: Settings) -> str:
    if not settings.tripo_api_key:
        raise TripoError("Set TRIPO_API_KEY and restart the server.", status_code=400)
    return settings.tripo_api_key


async def _request_json(
    client: httpx.AsyncClient,
    method: str,
    url: str,
    key: str,
    **kwargs: Any,
) -> dict[str, Any]:
    headers = {"Authorization": f"Bearer {key}", **kwargs.pop("headers", {})}
    try:
        resp = await client.request(method, url, headers=headers, **kwargs)
    except httpx.HTTPError as exc:
        raise TripoError(f"Tripo connection error: {exc}", status_code=502) from exc
    try:
        payload = resp.json()
    except ValueError as exc:
        raise TripoError(f"Tripo returned non-JSON response ({resp.status_code})", status_code=502) from exc
    if not resp.is_success or payload.get("code"):
        raise TripoError(payload.get("message") or f"Tripo {resp.status_code}", status_code=502)
    return payload.get("data") or {}


def _filename_for_content_type(content_type: str | None) -> str:
    ct = (content_type or "").lower()
    if "png" in ct:
        return "jewellery.png"
    if "webp" in ct:
        return "jewellery.webp"
    return "jewellery.jpg"


async def create_generation_task(
    image_bytes: bytes,
    content_type: str | None,
    settings: Settings,
) -> dict[str, Any]:
    key = _require_key(settings)
    if len(image_bytes) > settings.max_upload_bytes:
        raise TripoError("Image exceeds maximum allowed size (20 MB).", status_code=413)
    mime = content_type or "image/png"
    filename = _filename_for_content_type(mime)
    async with httpx.AsyncClient(timeout=120.0) as client:
        file_data = await _request_json(
            client,
            "POST",
            f"{settings.tripo_base}/files",
            key,
            files={"file": (filename, image_bytes, mime)},
        )
        file_token = file_data.get("file_token")
        if not file_token:
            raise TripoError("Tripo did not return a file_token.", status_code=502)
        return await _request_json(
            client,
            "POST",
            f"{settings.tripo_base}/generation/image-to-model",
            key,
            json={
                "input": file_token,
                "model": settings.tripo_model,
                "texture": True,
                "pbr": True,
            },
        )


async def get_task_status(task_id: str, settings: Settings) -> dict[str, Any]:
    key = _require_key(settings)
    async with httpx.AsyncClient(timeout=60.0) as client:
        task = await _request_json(
            client,
            "GET",
            f"{settings.tripo_base}/tasks/{task_id}",
            key,
        )
        return {
            "status": task.get("status"),
            "progress": task.get("progress", 0),
            "output": task.get("output"),
        }


async def download_task_model(task_id: str, settings: Settings) -> bytes:
    task = await get_task_status(task_id, settings)
    model_url = (task.get("output") or {}).get("model_url")
    if not model_url:
        raise TripoError("Model URL is not ready yet.", status_code=409)
    async with httpx.AsyncClient(timeout=120.0) as client:
        try:
            resp = await client.get(model_url)
            resp.raise_for_status()
        except httpx.HTTPError as exc:
            raise TripoError(f"Failed to download model from Tripo: {exc}", status_code=502) from exc
        return resp.content
