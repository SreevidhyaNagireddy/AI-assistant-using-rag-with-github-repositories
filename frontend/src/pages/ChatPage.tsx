import React, { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Bot,
  ChevronDown,
  ChevronUp,
  Clock,
  Code2,
  ExternalLink,
  FolderGit2,
  Loader2,
  Send,
  Sparkles,
  Trash2,
  User,
  Workflow,
} from "lucide-react";
import { CodeBlock } from "../components/CodeBlock";
import { MarkdownRenderer } from "../components/MarkdownRenderer";
import { api, ApiError } from "../services/api";
import type {
  ChatMessageOut,
  PageView,
  RepositorySummary,
  SourceCitation,
} from "../types/api";

interface ChatPageProps {
  repositories: RepositorySummary[];
  activeRepoId: string | null;
  onSelectRepo: (repoId: string) => void;
  onNavigate: (page: PageView) => void;
  onOpenCitationInExplorer: (filePath: string, range: [number, number]) => void;
}

const STARTER_QUESTIONS = [
  "Explain the overall architecture of this repository.",
  "Which files handle API requests or routing?",
  "Where is authentication or configuration implemented?",
  "What happens when a user submits a request?",
];

interface LocalMessage extends ChatMessageOut {
  workflow_steps?: string[];
  retrieval_time_ms?: number;
  generation_time_ms?: number;
  model_used?: string;
}

export const ChatPage: React.FC<ChatPageProps> = ({
  repositories,
  activeRepoId,
  onSelectRepo,
  onNavigate,
  onOpenCitationInExplorer,
}) => {
  const [messages, setMessages] = useState<LocalMessage[]>([]);
  const [question, setQuestion] = useState("");
  const [loading, setLoading] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expandedCitations, setExpandedCitations] = useState<Record<string, boolean>>({});
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const activeRepo =
    repositories.find((r) => r.repo_id === activeRepoId) || repositories[0] || null;

  useEffect(() => {
    if (!activeRepo) {
      setMessages([]);
      return;
    }
    let cancelled = false;
    setLoadingHistory(true);
    setError(null);
    api
      .getChatHistory(activeRepo.repo_id)
      .then((res) => {
        if (!cancelled) {
          setMessages(res.messages);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof ApiError ? err.message : "Failed to load chat history."
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingHistory(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeRepo?.repo_id]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

  const sendQuestion = async (textToSend?: string) => {
    const q = (textToSend ?? question).trim();
    if (!q || !activeRepo || loading) return;

    setError(null);
    if (!textToSend) setQuestion("");
    setLoading(true);

    const optimisticUser: LocalMessage = {
      id: Date.now(),
      session_id: `repo-${activeRepo.repo_id}`,
      repo_id: activeRepo.repo_id,
      role: "user",
      content: q,
      citations: [],
      created_at: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimisticUser]);

    try {
      const res = await api.queryRag(
        activeRepo.repo_id,
        q,
        `repo-${activeRepo.repo_id}`
      );
      const assistantMsg: LocalMessage = {
        id: Date.now() + 1,
        session_id: res.session_id,
        repo_id: res.repo_id,
        role: "assistant",
        content: res.answer,
        citations: res.citations,
        query_time_ms: res.query_time_ms,
        workflow_steps: res.workflow_steps,
        retrieval_time_ms: res.retrieval_time_ms,
        generation_time_ms: res.generation_time_ms,
        model_used: res.model_used,
        created_at: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, assistantMsg]);
    } catch (err) {
      if (
        err instanceof ApiError &&
        (err.status === 401 || err.status === 429 || err.status === 502 || err.status === 503)
      ) {
        try {
          const fallbackSearch = await api.searchCode(activeRepo.repo_id, q, 6);
          const fallbackCitations: SourceCitation[] = fallbackSearch.hits.map((h) => ({
            file_path: h.file_path,
            language: h.language,
            symbol_name: h.symbol_name,
            symbol_kind: h.symbol_kind,
            line_start: h.line_start,
            line_end: h.line_end,
            snippet: h.content,
            relevance_score: h.rerank_score,
          }));
          const summaryBullets = fallbackCitations
            .map(
              (c, idx) =>
                `${idx + 1}. \`${c.file_path}\` — **${c.symbol_kind}** \`${c.symbol_name}\` (lines ${c.line_start}-${c.line_end})`
            )
            .join("\n");
          setMessages((prev) => [
            ...prev,
            {
              id: Date.now() + 1,
              session_id: `repo-${activeRepo.repo_id}`,
              repo_id: activeRepo.repo_id,
              role: "assistant",
              content:
                `### Retrieved Code Context (LLM Unavailable)\n\n` +
                `> **LLM Status:** ${err.message}\n\n` +
                `FAISS + BM25 hybrid retrieval succeeded in **${fallbackSearch.query_time_ms.toFixed(1)} ms** and located **${fallbackCitations.length}** relevant AST code blocks in \`${activeRepo.full_name}\`:\n\n` +
                `${summaryBullets}\n\n` +
                `Expand any **Source Reference** below to inspect the syntax-highlighted code or click **Open** to jump straight to those lines in Code Explorer.`,
              citations: fallbackCitations,
              query_time_ms: fallbackSearch.query_time_ms,
              model_used: "faiss+bm25-retrieval-only",
              created_at: new Date().toISOString(),
            },
          ]);
          return;
        } catch {
          // Fall through to standard error banner
        }
      }
      setError(
        err instanceof ApiError
          ? err.message
          : "Failed to query RAG pipeline. Check backend connection and API keys."
      );
    } finally {
      setLoading(false);
    }
  };

  const handleClearHistory = async () => {
    if (!activeRepo) return;
    try {
      await api.clearChatHistory(activeRepo.repo_id);
      setMessages([]);
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not clear history.");
    }
  };

  const toggleCitation = (key: string) => {
    setExpandedCitations((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  if (!activeRepo) {
    return (
      <div className="mx-auto max-w-2xl rounded-2xl border border-dashed border-white/10 bg-[#0b0f17]/90 p-10 text-center">
        <FolderGit2 className="mx-auto h-12 w-12 text-zinc-600" />
        <h2 className="font-display mt-4 text-lg font-semibold text-white">
          No Indexed Repository Selected
        </h2>
        <p className="mt-1.5 text-sm text-zinc-400">
          Connect and index a GitHub repository first so the AI assistant can search its
          AST code chunks.
        </p>
        <button
          type="button"
          onClick={() => onNavigate("connect")}
          className="mt-5 rounded-xl bg-cyan-500 px-5 py-2.5 text-sm font-bold text-slate-950 hover:bg-cyan-400"
        >
          Connect Repository
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto flex h-[calc(100vh-7rem)] max-w-5xl flex-col rounded-2xl border border-white/[0.08] bg-[#0a0e16]/95 shadow-2xl overflow-hidden">
      {/* Top Chat Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] bg-[#0d121d] px-5 py-3.5">
        <div className="flex items-center gap-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
            <Bot className="h-4 w-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-display text-sm font-semibold text-white">AI Code Assistant</span>
              <select
                value={activeRepo.repo_id}
                onChange={(e) => onSelectRepo(e.target.value)}
                className="rounded-lg border border-white/10 bg-[#06080d] px-2.5 py-1 font-mono text-xs text-cyan-300 outline-none focus:border-cyan-500"
              >
                {repositories.map((r) => (
                  <option key={r.repo_id} value={r.repo_id}>
                    {r.full_name}
                  </option>
                ))}
              </select>
            </div>
            <div className="text-[11px] text-zinc-500">
              {activeRepo.total_files} files • {activeRepo.total_chunks} AST chunks •{" "}
              {activeRepo.embedding_model}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={handleClearHistory}
          disabled={messages.length === 0}
          className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs text-zinc-400 transition hover:border-rose-500/40 hover:text-rose-300 disabled:opacity-40"
        >
          <Trash2 className="h-3.5 w-3.5" />
          <span>Clear History</span>
        </button>
      </div>

      {/* Messages Scroll Area */}
      <div className="flex-1 overflow-y-auto p-5 space-y-6">
        {loadingHistory ? (
          <div className="flex items-center justify-center py-12 text-sm text-zinc-400">
            <Loader2 className="mr-2 h-4 w-4 animate-spin text-cyan-400" />
            Loading conversation history...
          </div>
        ) : messages.length === 0 ? (
          <div className="mx-auto max-w-2xl py-8 text-center space-y-6">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-cyan-500/15 border border-cyan-500/30 text-cyan-400">
              <Sparkles className="h-6 w-6" />
            </div>
            <div>
              <h3 className="font-display text-lg font-semibold text-white">
                Ask anything about {activeRepo.full_name}
              </h3>
              <p className="mt-1 text-xs text-zinc-400">
                Answers are retrieved via FAISS + BM25 hybrid search and grounded strictly
                in parsed source files with line-level citations.
              </p>
            </div>
            <div className="grid gap-2.5 sm:grid-cols-2 text-left">
              {STARTER_QUESTIONS.map((sq) => (
                <button
                  key={sq}
                  type="button"
                  onClick={() => sendQuestion(sq)}
                  className="rounded-xl border border-white/[0.07] bg-[#0e131e] p-3 text-xs text-zinc-300 transition hover:border-cyan-500/40 hover:bg-[#121928] hover:text-white"
                >
                  {sq}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => {
            const isUser = msg.role === "user";
            return (
              <div
                key={msg.id}
                className={`flex gap-3.5 ${isUser ? "justify-end" : "justify-start"}`}
              >
                {!isUser && (
                  <div className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-cyan-500/15 border border-cyan-500/30 text-cyan-300">
                    <Bot className="h-4 w-4" />
                  </div>
                )}

                <div
                  className={`max-w-[85%] space-y-3 ${
                    isUser
                      ? "rounded-2xl rounded-tr-xs bg-gradient-to-r from-cyan-500 to-emerald-500 px-4 py-3 text-sm font-medium text-slate-950 shadow-lg"
                      : "flex-1 rounded-2xl border border-white/[0.07] bg-[#0e131e] p-4 sm:p-5"
                  }`}
                >
                  {isUser ? (
                    <div className="whitespace-pre-wrap">{msg.content}</div>
                  ) : (
                    <>
                      <MarkdownRenderer content={msg.content} />

                      {/* Telemetry & LangGraph Trace */}
                      {(msg.query_time_ms || msg.workflow_steps?.length) && (
                        <div className="flex flex-wrap items-center gap-2 border-t border-white/[0.07] pt-3 text-[11px] text-zinc-500">
                          {msg.query_time_ms !== undefined && msg.query_time_ms !== null && (
                            <span className="inline-flex items-center gap-1 rounded-md bg-[#070a10] px-2 py-0.5 font-mono text-zinc-300">
                              <Clock className="h-3 w-3 text-emerald-400" />
                              {msg.query_time_ms.toFixed(0)} ms
                            </span>
                          )}
                          {msg.model_used && (
                            <span className="rounded-md bg-[#070a10] px-2 py-0.5 font-mono text-cyan-300">
                              {msg.model_used}
                            </span>
                          )}
                          {msg.workflow_steps && msg.workflow_steps.length > 0 && (
                            <span
                              className="inline-flex items-center gap-1 rounded-md bg-[#070a10] px-2 py-0.5 text-zinc-400"
                              title={msg.workflow_steps.join(" -> ")}
                            >
                              <Workflow className="h-3 w-3 text-sky-400" />
                              LangGraph: {msg.workflow_steps.length} steps
                            </span>
                          )}
                        </div>
                      )}

                      {/* Source Citations */}
                      {msg.citations && msg.citations.length > 0 && (
                        <div className="border-t border-white/[0.07] pt-3 space-y-2">
                          <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                            Source References ({msg.citations.length})
                          </div>
                          <div className="space-y-2">
                            {msg.citations.map((cit: SourceCitation, idx: number) => {
                              const key = `${msg.id}-${idx}`;
                              const expanded = Boolean(expandedCitations[key]);
                              return (
                                <div
                                  key={key}
                                  className="rounded-xl border border-white/[0.07] bg-[#070a10] overflow-hidden"
                                >
                                  <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
                                    <button
                                      type="button"
                                      onClick={() => toggleCitation(key)}
                                      className="flex items-center gap-2 text-left font-mono text-zinc-200 hover:text-cyan-300"
                                    >
                                      {expanded ? (
                                        <ChevronUp className="h-3.5 w-3.5 text-zinc-500" />
                                      ) : (
                                        <ChevronDown className="h-3.5 w-3.5 text-zinc-500" />
                                      )}
                                      <span>{cit.file_path}</span>
                                      <span className="rounded bg-white/[0.06] px-1.5 py-0.5 text-[10px] text-cyan-300">
                                        {cit.symbol_kind}: {cit.symbol_name}
                                      </span>
                                      <span className="text-[11px] text-zinc-500">
                                        L{cit.line_start}-{cit.line_end}
                                      </span>
                                    </button>

                                    <div className="flex items-center gap-2">
                                      <span className="font-mono text-[10px] text-emerald-400">
                                        score {(cit.relevance_score * 100).toFixed(0)}%
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          onOpenCitationInExplorer(cit.file_path, [
                                            cit.line_start,
                                            cit.line_end,
                                          ])
                                        }
                                        className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[11px] text-zinc-300 hover:border-cyan-500/50 hover:text-white"
                                      >
                                        <Code2 className="h-3 w-3" />
                                        <span>Open</span>
                                        <ExternalLink className="h-2.5 w-2.5" />
                                      </button>
                                    </div>
                                  </div>

                                  {expanded && (
                                    <div className="border-t border-white/[0.06] px-2 pb-2">
                                      <CodeBlock
                                        code={cit.snippet}
                                        language={cit.language}
                                        title={`${cit.file_path} (L${cit.line_start}-${cit.line_end})`}
                                        startLine={cit.line_start}
                                        maxHeightClass="max-h-72"
                                      />
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>

                {isUser && (
                  <div className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/[0.07] border border-white/10 text-zinc-300">
                    <User className="h-4 w-4" />
                  </div>
                )}
              </div>
            );
          })
        )}

        {loading && (
          <div className="flex items-center gap-3 text-xs text-zinc-400">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-cyan-500/15 border border-cyan-500/30 text-cyan-300">
              <Loader2 className="h-4 w-4 animate-spin" />
            </div>
            <div className="rounded-xl border border-white/[0.07] bg-[#0e131e] px-4 py-2.5">
              Running LangGraph RAG: searching FAISS + BM25, verifying context, generating
              grounded response...
            </div>
          </div>
        )}

        {error && (
          <div className="flex items-start gap-2.5 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3.5 text-xs text-rose-200">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            <span>{error}</span>
          </div>
        )}

        <div ref={bottomRef} />
      </div>

      {/* Input Box */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendQuestion();
        }}
        className="border-t border-white/[0.07] bg-[#0d121d] p-4"
      >
        <div className="flex items-end gap-2.5">
          <textarea
            rows={1}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                sendQuestion();
              }
            }}
            placeholder={`Ask a question about ${activeRepo.full_name}... (Enter to send, Shift+Enter for newline)`}
            className="max-h-36 min-h-[44px] flex-1 resize-none rounded-xl border border-white/10 bg-[#06080d] px-4 py-2.5 text-sm text-white placeholder-zinc-500 outline-none transition focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/20"
          />
          <button
            type="submit"
            disabled={loading || !question.trim()}
            className="inline-flex h-[44px] items-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 to-emerald-500 px-4 text-sm font-bold text-slate-950 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
            <span className="hidden sm:inline">Send</span>
          </button>
        </div>
      </form>
    </div>
  );
};
