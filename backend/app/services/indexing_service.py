import logging
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from typing import Dict, List, Optional

from app.core.config import get_settings
from app.core.security import make_repo_id, validate_github_url
from app.indexing.tree_sitter_parser import TreeSitterCodeParser
from app.models.schemas import (
    CodeChunkOut,
    IndexJobResponse,
    RepoFileInfo,
    RepositorySummary,
)
from app.retrieval.embeddings import EmbeddingConfigError, get_embeddings_client
from app.retrieval.vector_store import HybridCodeIndex
from app.services.github_service import GitHubIntegrationError, GitHubService
from app.services.storage_service import StorageService

logger = logging.getLogger(__name__)


class IndexingService:
    """Coordinates GitHub fetching, Tree-sitter AST parsing, embedding, and FAISS indexing."""

    def __init__(
        self,
        storage: StorageService,
        github: GitHubService,
        parser: TreeSitterCodeParser,
        index_store: HybridCodeIndex,
    ) -> None:
        self.settings = get_settings()
        self.storage = storage
        self.github = github
        self.parser = parser
        self.index_store = index_store
        self._jobs: Dict[str, IndexJobResponse] = {}
        self._lock = threading.Lock()
        self._executor = ThreadPoolExecutor(max_workers=2, thread_name_prefix="repo-indexer")

    def start_index_job(
        self, repo_url: str, branch: Optional[str] = None, force_reindex: bool = False
    ) -> IndexJobResponse:
        # Validate URL and embedding readiness synchronously before launching background job
        _, owner, repo = validate_github_url(repo_url)
        repo_id = make_repo_id(owner, repo)

        emb_provider, emb_model = self.settings.resolve_embedding_config()
        # Validate OpenAI key upfront if OpenAI embeddings are selected; avoid blocking HTTP thread on local model download
        if emb_provider == "openai" and not self.settings.has_openai_key:
            raise EmbeddingConfigError(
                "OPENAI_API_KEY is not configured in .env, so OpenAI embeddings cannot run. "
                "Add OPENAI_API_KEY to .env or set EMBEDDING_PROVIDER=local."
            )

        if not force_reindex:
            existing = self.storage.get_repository(repo_id)
            if existing and existing.status == "ready":
                job_id = uuid.uuid4().hex[:12]
                done_job = IndexJobResponse(
                    job_id=job_id,
                    repo_id=repo_id,
                    status="completed",
                    progress=100,
                    stage="cached",
                    message=f"Repository '{existing.full_name}' is already indexed and ready.",
                    indexing_time_ms=existing.indexing_time_ms,
                    repository=existing,
                )
                with self._lock:
                    self._jobs[job_id] = done_job
                return done_job

        job_id = uuid.uuid4().hex[:12]
        job = IndexJobResponse(
            job_id=job_id,
            repo_id=repo_id,
            status="queued",
            progress=5,
            stage="queued",
            message=f"Queued indexing for {owner}/{repo}...",
        )
        with self._lock:
            self._jobs[job_id] = job

        self._executor.submit(
            self._run_pipeline, job_id, owner, repo, repo_id, branch, emb_provider, emb_model
        )
        return job

    def get_job(self, job_id: str) -> Optional[IndexJobResponse]:
        with self._lock:
            return self._jobs.get(job_id)

    def _update_job(
        self,
        job_id: str,
        *,
        status: Optional[str] = None,
        progress: Optional[int] = None,
        stage: Optional[str] = None,
        message: Optional[str] = None,
        error: Optional[str] = None,
        indexing_time_ms: Optional[float] = None,
        repository: Optional[RepositorySummary] = None,
    ) -> None:
        with self._lock:
            cur = self._jobs.get(job_id)
            if not cur:
                return
            data = cur.model_dump()
            if status is not None:
                data["status"] = status
            if progress is not None:
                data["progress"] = progress
            if stage is not None:
                data["stage"] = stage
            if message is not None:
                data["message"] = message
            if error is not None:
                data["error"] = error
            if indexing_time_ms is not None:
                data["indexing_time_ms"] = indexing_time_ms
            if repository is not None:
                data["repository"] = repository
            self._jobs[job_id] = IndexJobResponse(**data)

    def _run_pipeline(
        self,
        job_id: str,
        owner: str,
        repo: str,
        repo_id: str,
        branch: Optional[str],
        emb_provider: str,
        emb_model: str,
    ) -> None:
        t0 = time.perf_counter()
        self._update_job(
            job_id,
            status="running",
            progress=8,
            stage="connecting",
            message=f"Connecting to GitHub for {owner}/{repo}...",
        )

        try:
            fetched = self.github.fetch_repository(
                owner=owner,
                repo=repo,
                branch=branch,
                progress_cb=lambda pct, stg, msg: self._update_job(
                    job_id, progress=pct, stage=stg, message=msg
                ),
            )

            self._update_job(
                job_id,
                progress=55,
                stage="parsing",
                message=f"Parsing {len(fetched.files)} files with Tree-sitter AST...",
            )

            files_info: List[RepoFileInfo] = []
            all_chunks: List[CodeChunkOut] = []
            lang_counts: Dict[str, int] = {}
            total_symbols = 0

            for rel_path, content in fetched.files.items():
                lang = fetched.file_languages.get(rel_path, "text")
                parsed = self.parser.parse_file(rel_path, content, lang)
                lang_counts[lang] = lang_counts.get(lang, 0) + 1
                total_symbols += len(parsed.symbols)
                all_chunks.extend(parsed.chunks)
                files_info.append(
                    RepoFileInfo(
                        path=rel_path,
                        language=lang,
                        size_bytes=len(content.encode("utf-8")),
                        line_count=parsed.line_count,
                        chunk_count=len(parsed.chunks),
                        symbols=parsed.symbols,
                    )
                )

            if not all_chunks:
                raise RuntimeError("No code chunks could be extracted from repository files.")

            self._update_job(
                job_id,
                progress=75,
                stage="embedding",
                message=f"Generating embeddings for {len(all_chunks)} AST chunks ({emb_model}) & building FAISS index...",
            )

            self.index_store.build_and_save(
                repo_id=repo_id,
                chunks=all_chunks,
                embedding_provider=emb_provider,
                embedding_model=emb_model,
            )

            self._update_job(
                job_id,
                progress=93,
                stage="saving",
                message="Persisting repository metadata, AST symbols, and FAISS vector store...",
            )

            elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
            summary = RepositorySummary(
                repo_id=repo_id,
                owner=fetched.owner,
                name=fetched.name,
                full_name=fetched.full_name,
                url=fetched.url,
                description=fetched.description,
                default_branch=fetched.default_branch,
                stars=fetched.stars,
                forks=fetched.forks,
                primary_language=fetched.primary_language,
                languages=dict(sorted(lang_counts.items(), key=lambda x: x[1], reverse=True)),
                total_files=len(files_info),
                total_chunks=len(all_chunks),
                total_symbols=total_symbols,
                embedding_provider=emb_provider,
                embedding_model=emb_model,
                indexing_time_ms=elapsed_ms,
                indexed_at=datetime.now(timezone.utc).isoformat(),
                status="ready",
                avatar_url=fetched.avatar_url,
                license_name=fetched.license_name,
            )

            self.storage.save_repository(
                summary=summary,
                files_info=files_info,
                file_contents=fetched.files,
                chunks=all_chunks,
            )

            self._update_job(
                job_id,
                status="completed",
                progress=100,
                stage="completed",
                message=f"Indexed {summary.total_files} files ({summary.total_chunks} AST chunks) in {elapsed_ms/1000:.2f}s.",
                indexing_time_ms=elapsed_ms,
                repository=summary,
            )
        except (GitHubIntegrationError, EmbeddingConfigError) as exc:
            elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
            logger.warning("Indexing failed for %s: %s", repo_id, exc)
            self._update_job(
                job_id,
                status="failed",
                progress=100,
                stage="failed",
                message=str(exc),
                error=str(exc),
                indexing_time_ms=elapsed_ms,
            )
        except Exception as exc:
            elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
            logger.exception("Unexpected indexing failure for %s", repo_id)
            self._update_job(
                job_id,
                status="failed",
                progress=100,
                stage="failed",
                message=f"Indexing failed: {exc}",
                error=str(exc),
                indexing_time_ms=elapsed_ms,
            )
