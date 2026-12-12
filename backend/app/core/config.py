from pathlib import Path
from typing import List, Optional, Tuple

from dotenv import dotenv_values
from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

PROJECT_ROOT = Path(__file__).resolve().parents[3]
ENV_FILE_PATH = PROJECT_ROOT / ".env"


class Settings(BaseSettings):
    """Application settings loaded safely from environment variables / .env."""

    model_config = SettingsConfigDict(
        env_file=str(ENV_FILE_PATH),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "CodeRAG Studio — AI Code Assistant"
    app_version: str = "1.0.0"

    # Secrets (never exposed to frontend)
    openai_api_key: str = Field(default="", repr=False)
    github_token: str = Field(default="", repr=False)

    # Models
    openai_chat_model: str = "gpt-4o-mini"
    openai_temperature: float = 0.1
    openai_base_url: str = ""

    # Embeddings: "local" (default), "openai", or "auto"
    embedding_provider: str = "local"
    openai_embedding_model: str = "text-embedding-3-small"
    local_embedding_model: str = "BAAI/bge-small-en-v1.5"

    # Indexing & Retrieval
    max_repo_files: int = 250
    max_file_size_kb: int = 256
    top_k_retrieval: int = 8

    # Storage
    data_dir: str = "./data"

    # Server
    backend_host: str = "0.0.0.0"
    backend_port: int = 8000
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    @property
    def has_openai_key(self) -> bool:
        key = (self.openai_api_key or "").strip()
        # Real OpenAI keys start with sk- and are longer than short placeholders
        return len(key) >= 20 and key.startswith("sk-") and not key.startswith("your_")

    @property
    def has_github_token(self) -> bool:
        tok = (self.github_token or "").strip()
        return bool(tok) and not tok.startswith("your_")

    @property
    def resolved_data_dir(self) -> Path:
        raw = Path(self.data_dir)
        path = raw if raw.is_absolute() else (PROJECT_ROOT / raw)
        path.mkdir(parents=True, exist_ok=True)
        return path

    @property
    def indexes_dir(self) -> Path:
        p = self.resolved_data_dir / "indexes"
        p.mkdir(parents=True, exist_ok=True)
        return p

    @property
    def repos_dir(self) -> Path:
        p = self.resolved_data_dir / "repos"
        p.mkdir(parents=True, exist_ok=True)
        return p

    @property
    def db_path(self) -> Path:
        db_dir = self.resolved_data_dir / "db"
        db_dir.mkdir(parents=True, exist_ok=True)
        return db_dir / "app.db"

    @property
    def cors_origins_list(self) -> List[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    def resolve_embedding_config(self) -> tuple[str, str]:
        """Resolve which embedding provider & model to use for new indexing."""
        pref = (self.embedding_provider or "auto").strip().lower()
        if pref == "openai":
            return ("openai", self.openai_embedding_model)
        if pref == "local":
            return ("local", self.local_embedding_model)
        # auto: use OpenAI if API key is configured, otherwise local FastEmbed
        if self.has_openai_key:
            return ("openai", self.openai_embedding_model)
        return ("local", self.local_embedding_model)


_cached_settings: Optional[Tuple[float, Settings]] = None


def get_settings() -> Settings:
    """Load settings and automatically refresh whenever the root .env file changes."""
    global _cached_settings
    mtime = ENV_FILE_PATH.stat().st_mtime if ENV_FILE_PATH.is_file() else -1.0
    if _cached_settings is not None and _cached_settings[0] == mtime:
        return _cached_settings[1]

    settings = Settings()
    if ENV_FILE_PATH.is_file():
        file_vals = dotenv_values(ENV_FILE_PATH)
        for env_key, attr in [
            ("OPENAI_API_KEY", "openai_api_key"),
            ("GITHUB_TOKEN", "github_token"),
            ("EMBEDDING_PROVIDER", "embedding_provider"),
            ("OPENAI_CHAT_MODEL", "openai_chat_model"),
            ("OPENAI_BASE_URL", "openai_base_url"),
        ]:
            val = (file_vals.get(env_key) or "").strip()
            if val:
                setattr(settings, attr, val)

    _cached_settings = (mtime, settings)
    return settings
