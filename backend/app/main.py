import logging
import os
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app.core.config import PROJECT_ROOT, get_settings
from app.routes.api import router

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)s | %(name)s | %(message)s",
)

settings = get_settings()

app = FastAPI(
    title=settings.app_name,
    version=settings.app_version,
    description=(
        "AI-powered code intelligence platform using GitHub REST API, Tree-sitter AST parsing, "
        "FAISS + BM25 hybrid retrieval, LangChain, LangGraph, and RAGAS evaluation."
    ),
    docs_url="/docs",
    redoc_url="/redoc",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(router)


def _resolve_static_dir() -> Path | None:
    candidates = [
        Path(os.environ["STATIC_DIR"]) if os.environ.get("STATIC_DIR") else None,
        Path("/app/static"),
        PROJECT_ROOT / "frontend" / "dist",
    ]
    for path in candidates:
        if path and (path / "index.html").is_file():
            return path
    return None


STATIC_DIR = _resolve_static_dir()

if STATIC_DIR is not None:
    assets_dir = STATIC_DIR / "assets"
    if assets_dir.is_dir():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")


@app.get("/", include_in_schema=False)
def root():
    if STATIC_DIR is not None:
        return FileResponse(str(STATIC_DIR / "index.html"))
    return {
        "name": settings.app_name,
        "version": settings.app_version,
        "docs": "/docs",
        "health": "/health",
    }
