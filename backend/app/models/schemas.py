from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, Field


class HealthResponse(BaseModel):
    status: str
    app_name: str
    version: str
    openai_configured: bool
    github_token_configured: bool
    indexed_repositories: int


class SymbolInfo(BaseModel):
    name: str
    kind: str  # function, class, method, interface, struct, import
    line_start: int
    line_end: int
    signature: str = ""
    parent: Optional[str] = None


class CodeChunkOut(BaseModel):
    chunk_id: str
    file_path: str
    language: str
    symbol_name: str
    symbol_kind: str
    line_start: int
    line_end: int
    content: str
    imports: List[str] = Field(default_factory=list)


class RepoFileInfo(BaseModel):
    path: str
    language: str
    size_bytes: int
    line_count: int
    chunk_count: int
    symbols: List[SymbolInfo] = Field(default_factory=list)


class RepositorySummary(BaseModel):
    repo_id: str
    owner: str
    name: str
    full_name: str
    url: str
    description: Optional[str] = None
    default_branch: str
    stars: int = 0
    forks: int = 0
    primary_language: Optional[str] = None
    languages: Dict[str, int] = Field(default_factory=dict)
    total_files: int = 0
    total_chunks: int = 0
    total_symbols: int = 0
    embedding_provider: str = ""
    embedding_model: str = ""
    indexing_time_ms: float = 0.0
    indexed_at: str = ""
    status: Literal["indexing", "ready", "failed"] = "ready"
    avatar_url: Optional[str] = None
    license_name: Optional[str] = None


class IndexRepositoryRequest(BaseModel):
    repo_url: str = Field(..., min_length=10, max_length=500, description="HTTPS GitHub repository URL")
    branch: Optional[str] = Field(default=None, max_length=120, description="Optional branch override")
    force_reindex: bool = Field(default=False, description="Force re-indexing even if cached")


class IndexJobResponse(BaseModel):
    job_id: str
    repo_id: str
    status: Literal["queued", "running", "completed", "failed"]
    progress: int = Field(ge=0, le=100)
    stage: str
    message: str
    error: Optional[str] = None
    indexing_time_ms: Optional[float] = None
    repository: Optional[RepositorySummary] = None


class RepoFilesResponse(BaseModel):
    repo_id: str
    total_files: int
    files: List[RepoFileInfo]


class FileContentResponse(BaseModel):
    repo_id: str
    path: str
    language: str
    content: str
    line_count: int
    symbols: List[SymbolInfo] = Field(default_factory=list)
    chunks: List[CodeChunkOut] = Field(default_factory=list)


class SearchRequest(BaseModel):
    repo_id: str = Field(..., min_length=1, max_length=200)
    query: str = Field(..., min_length=1, max_length=1000)
    top_k: int = Field(default=8, ge=1, le=25)


class SearchHit(BaseModel):
    chunk_id: str
    file_path: str
    language: str
    symbol_name: str
    symbol_kind: str
    line_start: int
    line_end: int
    content: str
    vector_score: float = 0.0
    bm25_score: float = 0.0
    rerank_score: float = 0.0
    match_reason: str = ""


class SearchResponse(BaseModel):
    repo_id: str
    query: str
    hits: List[SearchHit]
    query_time_ms: float


class QueryRequest(BaseModel):
    repo_id: str = Field(..., min_length=1, max_length=200)
    question: str = Field(..., min_length=2, max_length=4000)
    session_id: Optional[str] = Field(default=None, max_length=120)
    top_k: int = Field(default=8, ge=1, le=20)


class SourceCitation(BaseModel):
    file_path: str
    language: str
    symbol_name: str
    symbol_kind: str
    line_start: int
    line_end: int
    snippet: str
    relevance_score: float


class QueryResponse(BaseModel):
    repo_id: str
    session_id: str
    question: str
    answer: str
    citations: List[SourceCitation]
    grounded: bool
    workflow_steps: List[str] = Field(default_factory=list)
    query_time_ms: float
    retrieval_time_ms: float
    generation_time_ms: float
    model_used: str


class ChatMessageOut(BaseModel):
    id: int
    session_id: str
    repo_id: str
    role: Literal["user", "assistant"]
    content: str
    citations: List[SourceCitation] = Field(default_factory=list)
    query_time_ms: Optional[float] = None
    created_at: str


class ChatHistoryResponse(BaseModel):
    messages: List[ChatMessageOut]
    total: int


class GitHubRateLimitInfo(BaseModel):
    limit: Optional[int] = None
    remaining: Optional[int] = None
    reset_at: Optional[str] = None
    authenticated: bool = False


class SettingsStatusResponse(BaseModel):
    app_name: str
    version: str
    openai_configured: bool
    github_token_configured: bool
    chat_model: str
    embedding_provider: str
    embedding_model: str
    supported_languages: List[str]
    github_rate_limit: GitHubRateLimitInfo
    indexed_repo_count: int


class EvaluationSampleInput(BaseModel):
    question: str = Field(..., min_length=2, max_length=1000)
    ground_truth: Optional[str] = Field(default=None, max_length=4000)


class EvaluateRequest(BaseModel):
    repo_id: str = Field(..., min_length=1, max_length=200)
    samples: Optional[List[EvaluationSampleInput]] = None


class EvaluateResponse(BaseModel):
    repo_id: str
    sample_count: int
    metrics: Dict[str, Optional[float]]
    details: List[Dict[str, Any]]
    evaluation_time_ms: float
    ragas_used: bool
    note: str = ""
