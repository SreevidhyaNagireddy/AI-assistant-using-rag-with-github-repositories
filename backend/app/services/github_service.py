import io
import zipfile
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import PurePosixPath
from typing import Callable, Dict, Optional, Tuple

import httpx

from app.core.config import get_settings
from app.core.security import sanitize_relative_path
from app.models.schemas import GitHubRateLimitInfo

IGNORED_DIRS = {
    ".git",
    ".github",
    ".svn",
    ".hg",
    "node_modules",
    "bower_components",
    "venv",
    ".venv",
    "env",
    "__pycache__",
    ".pytest_cache",
    ".mypy_cache",
    ".ruff_cache",
    "dist",
    "build",
    "out",
    "target",
    "bin",
    "obj",
    ".next",
    ".nuxt",
    ".output",
    "coverage",
    ".idea",
    ".vscode",
    "vendor",
    "pods",
    "third_party",
}

EXTENSION_LANGUAGE_MAP: Dict[str, str] = {
    ".py": "python",
    ".pyi": "python",
    ".js": "javascript",
    ".jsx": "javascript",
    ".mjs": "javascript",
    ".cjs": "javascript",
    ".ts": "typescript",
    ".tsx": "tsx",
    ".java": "java",
    ".c": "c",
    ".h": "c",
    ".cpp": "cpp",
    ".cc": "cpp",
    ".cxx": "cpp",
    ".hpp": "cpp",
    ".hh": "cpp",
    ".go": "go",
    ".rs": "rust",
    ".rb": "ruby",
    ".php": "php",
    ".cs": "c_sharp",
    ".swift": "swift",
    ".kt": "kotlin",
    ".kts": "kotlin",
    ".scala": "scala",
    ".sh": "bash",
    ".bash": "bash",
    ".sql": "sql",
    ".yaml": "yaml",
    ".yml": "yaml",
    ".json": "json",
    ".toml": "toml",
    ".md": "markdown",
    ".rst": "markdown",
    ".html": "html",
    ".css": "css",
    ".scss": "css",
}

IMPORTANT_FILENAMES = {
    "Dockerfile",
    "Makefile",
    "README.md",
    "README.rst",
    "pyproject.toml",
    "requirements.txt",
    "package.json",
    "go.mod",
    "Cargo.toml",
    "pom.xml",
    "build.gradle",
}

SKIP_FILENAMES = {
    "package-lock.json",
    "yarn.lock",
    "pnpm-lock.yaml",
    "poetry.lock",
    "Cargo.lock",
    "composer.lock",
}


class GitHubIntegrationError(Exception):
    """Raised when GitHub API returns an actionable error."""

    def __init__(self, message: str, status_code: int = 400) -> None:
        super().__init__(message)
        self.status_code = status_code


@dataclass
class FetchedRepoData:
    owner: str
    name: str
    full_name: str
    url: str
    description: Optional[str]
    default_branch: str
    stars: int
    forks: int
    primary_language: Optional[str]
    avatar_url: Optional[str]
    license_name: Optional[str]
    files: Dict[str, str]
    file_languages: Dict[str, str]
    skipped_files: int


def detect_language(path: str) -> Optional[str]:
    p = PurePosixPath(path)
    name = p.name
    if name in SKIP_FILENAMES or name.endswith(".min.js") or name.endswith(".min.css"):
        return None
    ext = p.suffix.lower()
    if ext in EXTENSION_LANGUAGE_MAP:
        return EXTENSION_LANGUAGE_MAP[ext]
    if name in IMPORTANT_FILENAMES:
        if name == "Dockerfile":
            return "dockerfile"
        if name == "Makefile":
            return "makefile"
        return "text"
    return None


def should_ignore_path(rel_path: str) -> bool:
    parts = PurePosixPath(rel_path).parts
    if any(part in IGNORED_DIRS or part.startswith(".") and part not in {".env.example"} for part in parts[:-1]):
        return True
    name = parts[-1] if parts else ""
    if name in SKIP_FILENAMES:
        return True
    return False


class GitHubService:
    """Secure GitHub REST API client with archive-based rate-limit optimization."""

    BASE_URL = "https://api.github.com"

    def __init__(self) -> None:
        self.settings = get_settings()

    def _headers(self) -> Dict[str, str]:
        headers = {
            "Accept": "application/vnd.github+json",
            "User-Agent": "CodeRAG-Studio/1.0",
            "X-GitHub-Api-Version": "2022-11-28",
        }
        if self.settings.has_github_token:
            headers["Authorization"] = f"Bearer {self.settings.github_token.strip()}"
        return headers

    def _handle_http_error(self, resp: httpx.Response, owner: str, repo: str) -> None:
        status = resp.status_code
        remaining = resp.headers.get("X-RateLimit-Remaining")
        reset_ts = resp.headers.get("X-RateLimit-Reset")

        if status == 404:
            raise GitHubIntegrationError(
                f"Repository '{owner}/{repo}' was not found or is private. "
                "If it is private, configure GITHUB_TOKEN in your .env file.",
                status_code=404,
            )
        if status == 401:
            raise GitHubIntegrationError(
                "GitHub authentication failed. Check that GITHUB_TOKEN in .env is valid.",
                status_code=401,
            )
        if status == 403:
            if remaining == "0":
                reset_str = ""
                if reset_ts and reset_ts.isdigit():
                    dt = datetime.fromtimestamp(int(reset_ts), tz=timezone.utc)
                    reset_str = f" Rate limit resets at {dt.strftime('%H:%M:%S UTC')}."
                raise GitHubIntegrationError(
                    f"GitHub API rate limit exceeded.{reset_str} "
                    "Add a GITHUB_TOKEN in .env to increase your limit from 60 to 5,000 requests/hour.",
                    status_code=429,
                )
            raise GitHubIntegrationError(
                f"Access forbidden for '{owner}/{repo}'. Check repository permissions or GITHUB_TOKEN.",
                status_code=403,
            )
        if status >= 400:
            raise GitHubIntegrationError(
                f"GitHub API error (HTTP {status}) while fetching '{owner}/{repo}'.",
                status_code=502,
            )

    def get_rate_limit(self) -> GitHubRateLimitInfo:
        try:
            with httpx.Client(timeout=10.0) as client:
                resp = client.get(f"{self.BASE_URL}/rate_limit", headers=self._headers())
            if resp.status_code != 200:
                return GitHubRateLimitInfo(authenticated=self.settings.has_github_token)
            core = resp.json().get("resources", {}).get("core", {})
            reset_ts = core.get("reset")
            reset_iso = (
                datetime.fromtimestamp(int(reset_ts), tz=timezone.utc).isoformat()
                if reset_ts
                else None
            )
            return GitHubRateLimitInfo(
                limit=core.get("limit"),
                remaining=core.get("remaining"),
                reset_at=reset_iso,
                authenticated=self.settings.has_github_token,
            )
        except Exception:
            return GitHubRateLimitInfo(authenticated=self.settings.has_github_token)

    def fetch_repository(
        self,
        owner: str,
        repo: str,
        branch: Optional[str] = None,
        progress_cb: Optional[Callable[[int, str, str], None]] = None,
    ) -> FetchedRepoData:
        def report(pct: int, stage: str, msg: str) -> None:
            if progress_cb:
                progress_cb(pct, stage, msg)

        report(10, "metadata", f"Fetching repository metadata for {owner}/{repo}...")
        try:
            with httpx.Client(timeout=25.0, follow_redirects=True) as client:
                meta_resp = client.get(
                    f"{self.BASE_URL}/repos/{owner}/{repo}",
                    headers=self._headers(),
                )
                if meta_resp.status_code >= 400:
                    self._handle_http_error(meta_resp, owner, repo)
                meta = meta_resp.json()

                target_branch = (branch or meta.get("default_branch") or "main").strip()
                report(
                    25,
                    "download",
                    f"Downloading archive for {owner}/{repo}@{target_branch} (1 API call)...",
                )

                zip_resp = client.get(
                    f"{self.BASE_URL}/repos/{owner}/{repo}/zipball/{target_branch}",
                    headers=self._headers(),
                    timeout=90.0,
                )
                if zip_resp.status_code >= 400:
                    self._handle_http_error(zip_resp, owner, repo)
                archive_bytes = zip_resp.content
        except GitHubIntegrationError:
            raise
        except httpx.TimeoutException as exc:
            raise GitHubIntegrationError(
                f"Timed out while downloading '{owner}/{repo}' from GitHub.",
                status_code=504,
            ) from exc
        except httpx.RequestError as exc:
            raise GitHubIntegrationError(
                f"Network error contacting GitHub API: {exc}",
                status_code=502,
            ) from exc

        report(42, "extract", "Extracting supported source files and filtering binaries...")
        files, file_langs, skipped = self._extract_archive(archive_bytes)

        if not files:
            raise GitHubIntegrationError(
                f"Repository '{owner}/{repo}' contains no supported source files to index.",
                status_code=422,
            )

        license_info = meta.get("license") or {}
        owner_info = meta.get("owner") or {}
        return FetchedRepoData(
            owner=owner_info.get("login") or owner,
            name=meta.get("name") or repo,
            full_name=meta.get("full_name") or f"{owner}/{repo}",
            url=meta.get("html_url") or f"https://github.com/{owner}/{repo}",
            description=meta.get("description"),
            default_branch=target_branch,
            stars=int(meta.get("stargazers_count") or 0),
            forks=int(meta.get("forks_count") or 0),
            primary_language=meta.get("language"),
            avatar_url=owner_info.get("avatar_url"),
            license_name=license_info.get("spdx_id") or license_info.get("name"),
            files=files,
            file_languages=file_langs,
            skipped_files=skipped,
        )

    def _extract_archive(
        self, archive_bytes: bytes
    ) -> Tuple[Dict[str, str], Dict[str, str], int]:
        max_files = self.settings.max_repo_files
        max_bytes = self.settings.max_file_size_kb * 1024

        candidates: list[tuple[int, str, str, bytes]] = []
        skipped = 0

        with zipfile.ZipFile(io.BytesIO(archive_bytes)) as zf:
            for info in zf.infolist():
                if info.is_dir():
                    continue
                # GitHub zipball prefixes all paths with `<owner>-<repo>-<sha>/`
                parts = info.filename.split("/", 1)
                if len(parts) < 2 or not parts[1]:
                    continue
                rel_raw = parts[1]
                try:
                    rel_path = sanitize_relative_path(rel_raw)
                except ValueError:
                    skipped += 1
                    continue

                if should_ignore_path(rel_path):
                    skipped += 1
                    continue

                lang = detect_language(rel_path)
                if not lang:
                    skipped += 1
                    continue

                if info.file_size <= 0 or info.file_size > max_bytes:
                    skipped += 1
                    continue

                raw_bytes = zf.read(info)
                # Reject binary content containing null bytes
                if b"\x00" in raw_bytes[:2048]:
                    skipped += 1
                    continue

                # Prioritize core code files over markdown/json/yaml when capping large repos
                priority = 0 if lang not in {"markdown", "json", "yaml", "toml", "text"} else 1
                candidates.append((priority, rel_path, lang, raw_bytes))

        # Deterministic sort: core source code first, then alphabetical path
        candidates.sort(key=lambda item: (item[0], item[1]))
        selected = candidates[:max_files]
        skipped += max(0, len(candidates) - len(selected))

        files: Dict[str, str] = {}
        file_langs: Dict[str, str] = {}
        for _, rel_path, lang, raw_bytes in selected:
            text = raw_bytes.decode("utf-8", errors="replace")
            if text.strip():
                files[rel_path] = text
                file_langs[rel_path] = lang

        return files, file_langs, skipped
