import type {
  ChatHistoryResponse,
  EvaluateResponse,
  FileContentResponse,
  HealthResponse,
  IndexJobResponse,
  QueryResponse,
  RepoFilesResponse,
  RepositorySummary,
  SearchResponse,
  SettingsStatusResponse,
} from "../types/api";

const rawBase = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim();
export const API_BASE =
  rawBase !== undefined && rawBase !== ""
    ? rawBase.replace(/\/$/, "")
    : import.meta.env.DEV
      ? "/api"
      : "";

export const DOCS_URL =
  API_BASE === "/api" ? "http://localhost:8000/docs" : `${API_BASE}/docs`;

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
  });

  const text = await res.text();
  let data: Record<string, unknown> | null = null;
  try {
    data = text ? (JSON.parse(text) as Record<string, unknown>) : null;
  } catch {
    data = null;
  }

  if (!res.ok) {
    const detail =
      (data && typeof data.detail === "string" && data.detail) ||
      `Request failed with HTTP ${res.status}`;
    throw new ApiError(detail, res.status);
  }

  return data as T;
}

export const api = {
  health: () => request<HealthResponse>("/health"),

  getSettingsStatus: () => request<SettingsStatusResponse>("/settings/status"),

  listRepositories: () => request<RepositorySummary[]>("/repositories"),

  getRepository: (repoId: string) =>
    request<RepositorySummary>(`/repository/${encodeURIComponent(repoId)}`),

  deleteRepository: (repoId: string) =>
    request<{ status: string; repo_id: string }>(
      `/repository/${encodeURIComponent(repoId)}`,
      { method: "DELETE" }
    ),

  startIndexRepository: (
    repoUrl: string,
    branch?: string,
    forceReindex = false
  ) =>
    request<IndexJobResponse>("/repository/index", {
      method: "POST",
      body: JSON.stringify({
        repo_url: repoUrl,
        branch: branch || null,
        force_reindex: forceReindex,
      }),
    }),

  getIndexJob: (jobId: string) =>
    request<IndexJobResponse>(`/repository/jobs/${encodeURIComponent(jobId)}`),

  getRepositoryFiles: (repoId: string) =>
    request<RepoFilesResponse>(`/repository/${encodeURIComponent(repoId)}/files`),

  getFileContent: (repoId: string, path: string) =>
    request<FileContentResponse>(
      `/repository/${encodeURIComponent(repoId)}/files/content?path=${encodeURIComponent(path)}`
    ),

  searchCode: (repoId: string, query: string, topK = 8) =>
    request<SearchResponse>("/search", {
      method: "POST",
      body: JSON.stringify({ repo_id: repoId, query, top_k: topK }),
    }),

  queryRag: (repoId: string, question: string, sessionId?: string, topK = 8) =>
    request<QueryResponse>("/query", {
      method: "POST",
      body: JSON.stringify({
        repo_id: repoId,
        question,
        session_id: sessionId || null,
        top_k: topK,
      }),
    }),

  getChatHistory: (repoId?: string, sessionId?: string) => {
    const params = new URLSearchParams();
    if (repoId) params.set("repo_id", repoId);
    if (sessionId) params.set("session_id", sessionId);
    const qs = params.toString();
    return request<ChatHistoryResponse>(`/chat/history${qs ? `?${qs}` : ""}`);
  },

  clearChatHistory: (repoId?: string, sessionId?: string) => {
    const params = new URLSearchParams();
    if (repoId) params.set("repo_id", repoId);
    if (sessionId) params.set("session_id", sessionId);
    const qs = params.toString();
    return request<{ deleted: number }>(`/chat/history${qs ? `?${qs}` : ""}`, {
      method: "DELETE",
    });
  },

  runEvaluation: (repoId: string) =>
    request<EvaluateResponse>("/evaluate", {
      method: "POST",
      body: JSON.stringify({ repo_id: repoId }),
    }),
};
