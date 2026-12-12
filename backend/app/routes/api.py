import uuid
from typing import Optional

from fastapi import APIRouter, HTTPException, Query, status

from app.core.config import get_settings
from app.core.security import URLValidationError, sanitize_relative_path, validate_repo_id
from app.evaluation.ragas_eval import RagasEvaluator
from app.indexing.tree_sitter_parser import AST_SUPPORTED_LANGUAGES, TreeSitterCodeParser
from app.models.schemas import (
    ChatHistoryResponse,
    EvaluateRequest,
    EvaluateResponse,
    FileContentResponse,
    HealthResponse,
    IndexJobResponse,
    IndexRepositoryRequest,
    QueryRequest,
    QueryResponse,
    RepoFilesResponse,
    RepositorySummary,
    SearchRequest,
    SearchResponse,
    SettingsStatusResponse,
)
from app.rag.workflow import CodeRAGWorkflow, MissingOpenAIKeyError
from app.retrieval.embeddings import EmbeddingConfigError
from app.retrieval.vector_store import HybridCodeIndex, VectorIndexError
from app.services.github_service import GitHubService
from app.services.indexing_service import IndexingService
from app.services.storage_service import StorageService

router = APIRouter()

# Shared service instances initialized once at import time
_storage = StorageService()
_github = GitHubService()
_parser = TreeSitterCodeParser()
_index_store = HybridCodeIndex()
_indexing_service = IndexingService(_storage, _github, _parser, _index_store)
_rag_workflow = CodeRAGWorkflow(_storage, _index_store)
_evaluator = RagasEvaluator(_storage, _rag_workflow)


@router.get("/health", response_model=HealthResponse, tags=["System"])
async def health_check() -> HealthResponse:
    settings = get_settings()
    repos = _storage.list_repositories()
    return HealthResponse(
        status="ok",
        app_name=settings.app_name,
        version=settings.app_version,
        openai_configured=settings.has_openai_key,
        github_token_configured=settings.has_github_token,
        indexed_repositories=len(repos),
    )


@router.get("/settings/status", response_model=SettingsStatusResponse, tags=["System"])
def settings_status() -> SettingsStatusResponse:
    settings = get_settings()
    emb_provider, emb_model = settings.resolve_embedding_config()
    repos = _storage.list_repositories()
    rate_limit = _github.get_rate_limit()
    return SettingsStatusResponse(
        app_name=settings.app_name,
        version=settings.app_version,
        openai_configured=settings.has_openai_key,
        github_token_configured=settings.has_github_token,
        chat_model=settings.openai_chat_model,
        embedding_provider=emb_provider,
        embedding_model=emb_model,
        supported_languages=sorted(AST_SUPPORTED_LANGUAGES),
        github_rate_limit=rate_limit,
        indexed_repo_count=len(repos),
    )


@router.get("/repositories", response_model=list[RepositorySummary], tags=["Repositories"])
async def list_repositories() -> list[RepositorySummary]:
    return _storage.list_repositories()


@router.post(
    "/repository/index",
    response_model=IndexJobResponse,
    status_code=status.HTTP_202_ACCEPTED,
    tags=["Repositories"],
)
def index_repository(payload: IndexRepositoryRequest) -> IndexJobResponse:
    try:
        return _indexing_service.start_index_job(
            repo_url=payload.repo_url,
            branch=payload.branch,
            force_reindex=payload.force_reindex,
        )
    except URLValidationError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    except EmbeddingConfigError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc


@router.get("/repository/jobs/{job_id}", response_model=IndexJobResponse, tags=["Repositories"])
async def get_indexing_job(job_id: str) -> IndexJobResponse:
    job = _indexing_service.get_job(job_id)
    if not job:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Indexing job not found.")
    return job


@router.get("/repository/{repo_id}", response_model=RepositorySummary, tags=["Repositories"])
def get_repository(repo_id: str) -> RepositorySummary:
    try:
        safe_id = validate_repo_id(repo_id)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    repo = _storage.get_repository(safe_id)
    if not repo:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Repository '{safe_id}' not found.")
    return repo


@router.delete("/repository/{repo_id}", tags=["Repositories"])
def delete_repository(repo_id: str) -> dict[str, str]:
    try:
        safe_id = validate_repo_id(repo_id)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    deleted = _storage.delete_repository(safe_id)
    if not deleted:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Repository '{safe_id}' not found.")
    return {"status": "deleted", "repo_id": safe_id}


@router.get("/repository/{repo_id}/files", response_model=RepoFilesResponse, tags=["Code Explorer"])
def get_repository_files(repo_id: str) -> RepoFilesResponse:
    try:
        safe_id = validate_repo_id(repo_id)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    files = _storage.get_repository_files(safe_id)
    if files is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Repository '{safe_id}' not found.")
    return RepoFilesResponse(repo_id=safe_id, total_files=len(files), files=files)


@router.get(
    "/repository/{repo_id}/files/content",
    response_model=FileContentResponse,
    tags=["Code Explorer"],
)
def get_repository_file_content(
    repo_id: str, path: str = Query(..., min_length=1, max_length=500)
) -> FileContentResponse:
    try:
        safe_id = validate_repo_id(repo_id)
        safe_path = sanitize_relative_path(path)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    files = _storage.get_repository_files(safe_id)
    if files is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Repository '{safe_id}' not found.")

    content = _storage.get_file_content(safe_id, safe_path)
    if content is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"File '{safe_path}' not found.")

    file_meta = next((f for f in files if f.path == safe_path), None)
    all_chunks = _storage.get_repo_chunks(safe_id)
    file_chunks = [c for c in all_chunks if c.file_path == safe_path]

    return FileContentResponse(
        repo_id=safe_id,
        path=safe_path,
        language=file_meta.language if file_meta else "text",
        content=content,
        line_count=len(content.splitlines()),
        symbols=file_meta.symbols if file_meta else [],
        chunks=file_chunks,
    )


@router.post("/search", response_model=SearchResponse, tags=["Retrieval"])
def search_code(payload: SearchRequest) -> SearchResponse:
    try:
        safe_id = validate_repo_id(payload.repo_id)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    if not _storage.get_repository(safe_id):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Repository '{safe_id}' not found.")

    try:
        hits, query_ms = _index_store.search(safe_id, payload.query, top_k=payload.top_k)
        return SearchResponse(repo_id=safe_id, query=payload.query, hits=hits, query_time_ms=query_ms)
    except (VectorIndexError, EmbeddingConfigError) as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc


@router.post("/query", response_model=QueryResponse, tags=["RAG Chat"])
def query_repository(payload: QueryRequest) -> QueryResponse:
    try:
        safe_id = validate_repo_id(payload.repo_id)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    if not _storage.get_repository(safe_id):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Repository '{safe_id}' not found.")

    session_id = (payload.session_id or "").strip() or f"session-{uuid.uuid4().hex[:10]}"

    try:
        result = _rag_workflow.run(
            repo_id=safe_id,
            question=payload.question,
            session_id=session_id,
            top_k=payload.top_k,
        )
    except MissingOpenAIKeyError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    except (VectorIndexError, EmbeddingConfigError) as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    except Exception as exc:
        msg = str(exc)
        err_name = type(exc).__name__
        if "401" in msg or "Incorrect API key" in msg or "AuthenticationError" in err_name:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="OpenAI API key was rejected (401). Please update OPENAI_API_KEY in your root .env file.",
            ) from exc
        if "429" in msg or "insufficient_quota" in msg or "no credits" in msg.lower() or "RateLimitError" in err_name:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="OpenAI API quota/credits exhausted (429). Add billing credits on platform.openai.com or set a compatible OPENAI_BASE_URL (e.g. Groq/Gemini/Ollama) in .env.",
            ) from exc
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Error executing RAG pipeline: {exc}",
        ) from exc

    # Persist conversation messages
    _storage.add_chat_message(
        session_id=session_id,
        repo_id=safe_id,
        role="user",
        content=payload.question,
    )
    _storage.add_chat_message(
        session_id=session_id,
        repo_id=safe_id,
        role="assistant",
        content=result.answer,
        citations=result.citations,
        query_time_ms=result.query_time_ms,
    )
    return result


@router.get("/chat/history", response_model=ChatHistoryResponse, tags=["RAG Chat"])
def get_chat_history(
    repo_id: Optional[str] = Query(default=None),
    session_id: Optional[str] = Query(default=None),
    limit: int = Query(default=100, ge=1, le=500),
) -> ChatHistoryResponse:
    try:
        safe_repo = validate_repo_id(repo_id) if repo_id else None
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    messages = _storage.get_chat_history(repo_id=safe_repo, session_id=session_id, limit=limit)
    return ChatHistoryResponse(messages=messages, total=len(messages))


@router.delete("/chat/history", tags=["RAG Chat"])
def clear_chat_history(
    repo_id: Optional[str] = Query(default=None),
    session_id: Optional[str] = Query(default=None),
) -> dict[str, int]:
    try:
        safe_repo = validate_repo_id(repo_id) if repo_id else None
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    deleted_count = _storage.clear_chat_history(repo_id=safe_repo, session_id=session_id)
    return {"deleted": deleted_count}


@router.post("/evaluate", response_model=EvaluateResponse, tags=["Evaluation"])
def evaluate_rag(payload: EvaluateRequest) -> EvaluateResponse:
    try:
        safe_id = validate_repo_id(payload.repo_id)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    try:
        return _evaluator.evaluate(repo_id=safe_id, samples=payload.samples)
    except MissingOpenAIKeyError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"RAGAS evaluation failed: {exc}",
        ) from exc
