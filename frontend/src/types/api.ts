export type PageView =
  | "landing"
  | "dashboard"
  | "connect"
  | "chat"
  | "explorer"
  | "settings";

export interface HealthResponse {
  status: string;
  app_name: string;
  version: string;
  openai_configured: boolean;
  github_token_configured: boolean;
  indexed_repositories: number;
}

export interface SymbolInfo {
  name: string;
  kind: string;
  line_start: number;
  line_end: number;
  signature: string;
  parent?: string | null;
}

export interface CodeChunkOut {
  chunk_id: string;
  file_path: string;
  language: string;
  symbol_name: string;
  symbol_kind: string;
  line_start: number;
  line_end: number;
  content: string;
  imports: string[];
}

export interface RepoFileInfo {
  path: string;
  language: string;
  size_bytes: number;
  line_count: number;
  chunk_count: number;
  symbols: SymbolInfo[];
}

export interface RepositorySummary {
  repo_id: string;
  owner: string;
  name: string;
  full_name: string;
  url: string;
  description?: string | null;
  default_branch: string;
  stars: number;
  forks: number;
  primary_language?: string | null;
  languages: Record<string, number>;
  total_files: number;
  total_chunks: number;
  total_symbols: number;
  embedding_provider: string;
  embedding_model: string;
  indexing_time_ms: number;
  indexed_at: string;
  status: "indexing" | "ready" | "failed";
  avatar_url?: string | null;
  license_name?: string | null;
}

export interface IndexJobResponse {
  job_id: string;
  repo_id: string;
  status: "queued" | "running" | "completed" | "failed";
  progress: number;
  stage: string;
  message: string;
  error?: string | null;
  indexing_time_ms?: number | null;
  repository?: RepositorySummary | null;
}

export interface RepoFilesResponse {
  repo_id: string;
  total_files: number;
  files: RepoFileInfo[];
}

export interface FileContentResponse {
  repo_id: string;
  path: string;
  language: string;
  content: string;
  line_count: number;
  symbols: SymbolInfo[];
  chunks: CodeChunkOut[];
}

export interface SourceCitation {
  file_path: string;
  language: string;
  symbol_name: string;
  symbol_kind: string;
  line_start: number;
  line_end: number;
  snippet: string;
  relevance_score: number;
}

export interface QueryResponse {
  repo_id: string;
  session_id: string;
  question: string;
  answer: string;
  citations: SourceCitation[];
  grounded: boolean;
  workflow_steps: string[];
  query_time_ms: number;
  retrieval_time_ms: number;
  generation_time_ms: number;
  model_used: string;
}

export interface ChatMessageOut {
  id: number;
  session_id: string;
  repo_id: string;
  role: "user" | "assistant";
  content: string;
  citations: SourceCitation[];
  query_time_ms?: number | null;
  created_at: string;
}

export interface ChatHistoryResponse {
  messages: ChatMessageOut[];
  total: number;
}

export interface SearchHit {
  chunk_id: string;
  file_path: string;
  language: string;
  symbol_name: string;
  symbol_kind: string;
  line_start: number;
  line_end: number;
  content: string;
  vector_score: number;
  bm25_score: number;
  rerank_score: number;
  match_reason: string;
}

export interface SearchResponse {
  repo_id: string;
  query: string;
  hits: SearchHit[];
  query_time_ms: number;
}

export interface GitHubRateLimitInfo {
  limit?: number | null;
  remaining?: number | null;
  reset_at?: string | null;
  authenticated: boolean;
}

export interface SettingsStatusResponse {
  app_name: string;
  version: string;
  openai_configured: boolean;
  github_token_configured: boolean;
  chat_model: string;
  embedding_provider: string;
  embedding_model: string;
  supported_languages: string[];
  github_rate_limit: GitHubRateLimitInfo;
  indexed_repo_count: number;
}

export interface EvaluateResponse {
  repo_id: string;
  sample_count: number;
  metrics: Record<string, number | null>;
  details: Array<{
    question: string;
    answer_preview: string;
    citation_count: number;
    query_time_ms: number;
    grounded: boolean;
  }>;
  evaluation_time_ms: number;
  ragas_used: boolean;
  note: string;
}
