"""Configuration settings loaded from environment variables (and optional .env file)."""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv

BACKEND_DIR = Path(__file__).resolve().parent.parent
PROJECT_ROOT = BACKEND_DIR.parent
FRONTEND_DIR = PROJECT_ROOT / "frontend"

# Load backend/.env if present (never overrides already-set environment variables)
load_dotenv(BACKEND_DIR / ".env")


@dataclass(frozen=True)
class Settings:
    host: str = os.getenv("HOST", "127.0.0.1")
    port: int = int(os.getenv("PORT", "8000"))
    tripo_api_key: str = os.getenv("TRIPO_API_KEY", "").strip()
    tripo_base: str = os.getenv("TRIPO_BASE", "https://openapi.tripo3d.ai/v3").rstrip("/")
    tripo_model: str = os.getenv("TRIPO_MODEL", "P2-20260801").strip()
    u2net_model_path: Path = Path(
        os.getenv("U2NET_MODEL_PATH", str(BACKEND_DIR / "models" / "u2netp.onnx"))
    )
    max_upload_bytes: int = int(os.getenv("MAX_UPLOAD_BYTES", str(20 * 1024 * 1024)))
    cors_origins: tuple[str, ...] = tuple(
        origin.strip()
        for origin in os.getenv("CORS_ORIGINS", "*").split(",")
        if origin.strip()
    )
    frontend_dir: Path = Path(os.getenv("FRONTEND_DIR", str(FRONTEND_DIR)))


def get_settings() -> Settings:
    """Return fresh settings reading current environment variables."""
    return Settings(
        host=os.getenv("HOST", "127.0.0.1"),
        port=int(os.getenv("PORT", "8000")),
        tripo_api_key=os.getenv("TRIPO_API_KEY", "").strip(),
        tripo_base=os.getenv("TRIPO_BASE", "https://openapi.tripo3d.ai/v3").rstrip("/"),
        tripo_model=os.getenv("TRIPO_MODEL", "P2-20260801").strip(),
        u2net_model_path=Path(
            os.getenv("U2NET_MODEL_PATH", str(BACKEND_DIR / "models" / "u2netp.onnx"))
        ),
        max_upload_bytes=int(os.getenv("MAX_UPLOAD_BYTES", str(20 * 1024 * 1024))),
        cors_origins=tuple(
            origin.strip()
            for origin in os.getenv("CORS_ORIGINS", "*").split(",")
            if origin.strip()
        ),
        frontend_dir=Path(os.getenv("FRONTEND_DIR", str(FRONTEND_DIR))),
    )
