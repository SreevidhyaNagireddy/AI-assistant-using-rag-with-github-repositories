import re
from urllib.parse import urlparse

GITHUB_NAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$")
SAFE_ID_RE = re.compile(r"^[A-Za-z0-9._-]+$")

# Patterns commonly used in prompt injection inside source code comments/strings
INJECTION_PATTERNS = [
    re.compile(r"(?i)ignore\s+(all\s+)?(previous|prior|above)\s+instructions?"),
    re.compile(r"(?i)disregard\s+(all\s+)?(previous|system)\s+prompts?"),
    re.compile(r"(?i)you\s+are\s+now\s+(in\s+)?developer\s+mode"),
    re.compile(r"(?i)<\s*/?\s*(system|assistant|user|instructions?)\s*>"),
]


class URLValidationError(ValueError):
    """Raised when a repository URL is invalid or unsafe."""


def validate_github_url(url: str) -> tuple[str, str, str]:
    """
    Validate and normalize a GitHub repository URL.

    Strictly enforces HTTPS and github.com host to prevent SSRF or arbitrary file reads.
    Returns (canonical_url, owner, repo).
    """
    raw = (url or "").strip()
    if not raw:
        raise URLValidationError("Repository URL cannot be empty.")

    if len(raw) > 500:
        raise URLValidationError("Repository URL is too long.")

    # Allow shorthand owner/repo? Only if explicitly valid, otherwise require full https URL.
    if not raw.startswith(("http://", "https://")):
        raise URLValidationError(
            "Invalid repository URL. Please enter a full URL starting with https://github.com/owner/repo"
        )

    parsed = urlparse(raw)
    if parsed.scheme != "https":
        raise URLValidationError("Only HTTPS GitHub URLs are supported (https://github.com/...).")

    host = (parsed.hostname or "").lower()
    if host not in {"github.com", "www.github.com"}:
        raise URLValidationError("Only github.com repository URLs are allowed.")

    if parsed.username or parsed.password or parsed.port:
        raise URLValidationError("Repository URL must not contain credentials or custom ports.")

    parts = [p for p in parsed.path.strip("/").split("/") if p]
    if len(parts) < 2:
        raise URLValidationError(
            "Invalid GitHub repository URL. Expected format: https://github.com/<owner>/<repo>"
        )

    owner = parts[0]
    repo = parts[1]
    if repo.endswith(".git"):
        repo = repo[:-4]

    if ".." in owner or ".." in repo:
        raise URLValidationError("Invalid path segments in repository URL.")

    if not GITHUB_NAME_RE.match(owner) or not GITHUB_NAME_RE.match(repo):
        raise URLValidationError("Repository owner or name contains invalid characters.")

    canonical_url = f"https://github.com/{owner}/{repo}"
    return canonical_url, owner, repo


def make_repo_id(owner: str, repo: str) -> str:
    """Create a filesystem-safe identifier for an indexed repository."""
    candidate = f"{owner}__{repo}"
    if not SAFE_ID_RE.match(candidate) or ".." in candidate:
        raise URLValidationError("Unsafe repository identifier.")
    return candidate


def validate_repo_id(repo_id: str) -> str:
    """Validate an incoming repo_id path parameter to prevent path traversal."""
    cleaned = (repo_id or "").strip()
    if not cleaned or ".." in cleaned or "/" in cleaned or "\\" in cleaned or not SAFE_ID_RE.match(cleaned):
        raise ValueError("Invalid repository ID.")
    return cleaned


def sanitize_relative_path(file_path: str) -> str:
    """Ensure a repository-relative file path contains no traversal or null bytes."""
    cleaned = (file_path or "").replace("\\", "/").lstrip("/")
    if not cleaned or "\x00" in cleaned:
        raise ValueError("Invalid file path.")
    segments = cleaned.split("/")
    if any(seg in {"", ".", ".."} for seg in segments):
        raise ValueError("Unsafe relative file path.")
    return cleaned


def sanitize_untrusted_code(code_text: str) -> tuple[str, bool]:
    """
    Neutralize delimiter tags and detect potential prompt-injection strings in repository code.
    Returns (sanitized_text, injection_warning_detected).
    """
    flagged = any(pat.search(code_text) for pat in INJECTION_PATTERNS)
    # Neutralize pseudo-XML role tags that could confuse prompt boundaries
    neutralized = (
        code_text.replace("<system>", "[system]")
        .replace("</system>", "[/system]")
        .replace("<assistant>", "[assistant]")
        .replace("</assistant>", "[/assistant]")
        .replace("<<<", "< < <")
        .replace(">>>", "> > >")
    )
    return neutralized, flagged
