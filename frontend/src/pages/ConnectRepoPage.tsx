import React, { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Code2,
  GitBranch,
  Loader2,
  MessageSquareCode,
  RefreshCw,
  Rocket,
  Star,
} from "lucide-react";
import { api, ApiError } from "../services/api";
import type { IndexJobResponse, PageView, RepositorySummary } from "../types/api";

interface ConnectRepoPageProps {
  onIndexed: (repo: RepositorySummary) => void;
  onNavigate: (page: PageView) => void;
}

const EXAMPLE_REPOS = [
  { label: "psf/requests", url: "https://github.com/psf/requests" },
  { label: "pallets/flask", url: "https://github.com/pallets/flask" },
  { label: "tiangolo/fastapi", url: "https://github.com/tiangolo/fastapi" },
  { label: "encode/httpx", url: "https://github.com/encode/httpx" },
];

export const ConnectRepoPage: React.FC<ConnectRepoPageProps> = ({
  onIndexed,
  onNavigate,
}) => {
  const [repoUrl, setRepoUrl] = useState("https://github.com/psf/requests");
  const [branch, setBranch] = useState("");
  const [forceReindex, setForceReindex] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [job, setJob] = useState<IndexJobResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const pollTimer = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (pollTimer.current) {
        window.clearInterval(pollTimer.current);
      }
    };
  }, []);

  const stopPolling = () => {
    if (pollTimer.current) {
      window.clearInterval(pollTimer.current);
      pollTimer.current = null;
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    stopPolling();
    setError(null);
    setJob(null);
    setSubmitting(true);

    try {
      const initialJob = await api.startIndexRepository(
        repoUrl.trim(),
        branch.trim() || undefined,
        forceReindex
      );
      setJob(initialJob);

      if (initialJob.status === "completed" && initialJob.repository) {
        onIndexed(initialJob.repository);
        setSubmitting(false);
        return;
      }

      if (initialJob.status === "failed") {
        setError(initialJob.error || initialJob.message);
        setSubmitting(false);
        return;
      }

      pollTimer.current = window.setInterval(async () => {
        try {
          const latest = await api.getIndexJob(initialJob.job_id);
          setJob(latest);
          if (latest.status === "completed") {
            stopPolling();
            setSubmitting(false);
            if (latest.repository) {
              onIndexed(latest.repository);
            }
          } else if (latest.status === "failed") {
            stopPolling();
            setSubmitting(false);
            setError(latest.error || latest.message || "Indexing failed.");
          }
        } catch (pollErr) {
          stopPolling();
          setSubmitting(false);
          setError(
            pollErr instanceof ApiError
              ? pollErr.message
              : "Lost connection while polling indexing status."
          );
        }
      }, 900);
    } catch (err) {
      setSubmitting(false);
      setError(
        err instanceof ApiError
          ? err.message
          : "Failed to start repository indexing."
      );
    }
  };

  const completedRepo = job?.status === "completed" ? job.repository : null;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-white">Connect GitHub Repository</h1>
        <p className="mt-1 text-sm text-zinc-400">
          Fetch repository source code via GitHub API, parse AST structures with Tree-sitter,
          and store code embeddings in FAISS.
        </p>
      </div>

      {/* Form Card */}
      <form
        onSubmit={handleSubmit}
        className="rounded-2xl border border-white/[0.08] bg-[#0b0f17]/90 p-6 space-y-5 shadow-xl"
      >
        <div className="space-y-2">
          <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400">
            GitHub Repository URL
          </label>
          <input
            type="url"
            required
            value={repoUrl}
            onChange={(e) => setRepoUrl(e.target.value)}
            placeholder="https://github.com/owner/repository"
            className="w-full rounded-xl border border-white/10 bg-[#06080d] px-4 py-3 font-mono text-sm text-white placeholder-zinc-500 outline-none transition focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/20"
          />
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <span className="text-xs text-zinc-500">Quick examples:</span>
            {EXAMPLE_REPOS.map((ex) => (
              <button
                key={ex.url}
                type="button"
                onClick={() => setRepoUrl(ex.url)}
                className="rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 py-1 font-mono text-[11px] text-zinc-300 transition hover:border-cyan-500/50 hover:text-cyan-300"
              >
                {ex.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-zinc-400">
              Branch Override (optional)
            </label>
            <input
              type="text"
              value={branch}
              onChange={(e) => setBranch(e.target.value)}
              placeholder="Defaults to repo default branch"
              className="w-full rounded-xl border border-white/[0.08] bg-[#06080d] px-3.5 py-2.5 font-mono text-xs text-white placeholder-zinc-600 outline-none focus:border-cyan-500"
            />
          </div>

          <div className="flex items-end pb-1">
            <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-white/[0.08] bg-[#06080d] px-3.5 py-2.5 text-xs text-zinc-300 w-full">
              <input
                type="checkbox"
                checked={forceReindex}
                onChange={(e) => setForceReindex(e.target.checked)}
                className="h-4 w-4 rounded border-zinc-600 bg-zinc-900 text-cyan-500 focus:ring-cyan-500"
              />
              <RefreshCw className="h-3.5 w-3.5 text-zinc-400" />
              <span>Force fresh re-index</span>
            </label>
          </div>
        </div>

        <div className="flex items-center justify-end gap-3 pt-1">
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 to-emerald-500 px-5 py-2.5 text-sm font-bold text-slate-950 shadow-lg shadow-cyan-500/20 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Indexing Repository...</span>
              </>
            ) : (
              <>
                <Rocket className="h-4 w-4" />
                <span>Index Repository</span>
              </>
            )}
          </button>
        </div>
      </form>

      {/* Progress Indicator */}
      {job && (
        <div className="rounded-2xl border border-white/[0.08] bg-[#0b0f17]/90 p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              {job.status === "completed" ? (
                <CheckCircle2 className="h-5 w-5 text-emerald-400" />
              ) : job.status === "failed" ? (
                <AlertCircle className="h-5 w-5 text-rose-400" />
              ) : (
                <Loader2 className="h-5 w-5 animate-spin text-cyan-400" />
              )}
              <div>
                <div className="text-sm font-semibold text-white capitalize">
                  Stage: {job.stage}
                </div>
                <div className="text-xs text-zinc-400">{job.message}</div>
              </div>
            </div>
            <span className="font-mono text-sm font-bold text-cyan-300">
              {job.progress}%
            </span>
          </div>

          <div className="h-2.5 overflow-hidden rounded-full bg-white/[0.07]">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                job.status === "failed"
                  ? "bg-rose-500"
                  : job.status === "completed"
                    ? "bg-emerald-500"
                    : "bg-gradient-to-r from-cyan-500 to-emerald-500"
              }`}
              style={{ width: `${job.progress}%` }}
            />
          </div>
        </div>
      )}

      {/* Error Banner */}
      {error && (
        <div className="flex items-start gap-3 rounded-2xl border border-rose-500/40 bg-rose-500/10 p-4 text-sm text-rose-200">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-400" />
          <div>
            <div className="font-semibold text-rose-300">Indexing Error</div>
            <p className="mt-0.5 text-xs leading-relaxed text-rose-200/90">{error}</p>
          </div>
        </div>
      )}

      {/* Repository Details Card */}
      {completedRepo && (
        <div className="rounded-2xl border border-emerald-500/30 bg-gradient-to-br from-emerald-500/5 to-[#0b0f17] p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-center gap-3.5">
              {completedRepo.avatar_url && (
                <img
                  src={completedRepo.avatar_url}
                  alt={completedRepo.owner}
                  className="h-12 w-12 rounded-xl border border-white/10"
                />
              )}
              <div>
                <h2 className="font-display text-lg font-bold text-white">
                  {completedRepo.full_name}
                </h2>
                <p className="text-xs text-zinc-400">
                  {completedRepo.description || "Repository indexed and ready for AI queries."}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onNavigate("chat")}
                className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-cyan-400"
              >
                <MessageSquareCode className="h-4 w-4" />
                Ask AI Questions
              </button>
              <button
                type="button"
                onClick={() => onNavigate("explorer")}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.05] px-4 py-2 text-xs font-semibold text-zinc-200 hover:bg-white/10"
              >
                <Code2 className="h-4 w-4" />
                Code Explorer
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <div className="rounded-xl border border-white/[0.07] bg-[#070a10] p-3">
              <div className="text-[11px] text-zinc-500">Branch</div>
              <div className="mt-1 flex items-center gap-1 font-mono text-xs font-semibold text-white">
                <GitBranch className="h-3.5 w-3.5 text-cyan-400" />
                {completedRepo.default_branch}
              </div>
            </div>
            <div className="rounded-xl border border-white/[0.07] bg-[#070a10] p-3">
              <div className="text-[11px] text-zinc-500">Stars</div>
              <div className="mt-1 flex items-center gap-1 text-xs font-semibold text-white">
                <Star className="h-3.5 w-3.5 text-amber-400" />
                {completedRepo.stars.toLocaleString()}
              </div>
            </div>
            <div className="rounded-xl border border-white/[0.07] bg-[#070a10] p-3">
              <div className="text-[11px] text-zinc-500">Indexed Files</div>
              <div className="mt-1 text-xs font-semibold text-white">
                {completedRepo.total_files}
              </div>
            </div>
            <div className="rounded-xl border border-white/[0.07] bg-[#070a10] p-3">
              <div className="text-[11px] text-zinc-500">AST Chunks</div>
              <div className="mt-1 text-xs font-semibold text-white">
                {completedRepo.total_chunks}
              </div>
            </div>
            <div className="rounded-xl border border-white/[0.07] bg-[#070a10] p-3">
              <div className="text-[11px] text-zinc-500">Index Time</div>
              <div className="mt-1 font-mono text-xs font-semibold text-emerald-400">
                {(completedRepo.indexing_time_ms / 1000).toFixed(2)}s
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
