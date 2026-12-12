import React, { useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Cpu,
  FlaskConical,
  KeyRound,
  Loader2,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { api, ApiError } from "../services/api";
import type {
  EvaluateResponse,
  RepositorySummary,
  SettingsStatusResponse,
} from "../types/api";

interface SettingsPageProps {
  repositories: RepositorySummary[];
  activeRepoId: string | null;
}

export const SettingsPage: React.FC<SettingsPageProps> = ({
  repositories,
  activeRepoId,
}) => {
  const [status, setStatus] = useState<SettingsStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [evalRepoId, setEvalRepoId] = useState<string>(
    activeRepoId || repositories[0]?.repo_id || ""
  );
  const [evaluating, setEvaluating] = useState(false);
  const [evalResult, setEvalResult] = useState<EvaluateResponse | null>(null);
  const [evalError, setEvalError] = useState<string | null>(null);

  const loadStatus = () => {
    setLoading(true);
    api
      .getSettingsStatus()
      .then(setStatus)
      .catch(() => {})
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadStatus();
  }, []);

  useEffect(() => {
    if (!evalRepoId && (activeRepoId || repositories[0])) {
      setEvalRepoId(activeRepoId || repositories[0].repo_id);
    }
  }, [activeRepoId, repositories]);

  const handleRunEval = async () => {
    if (!evalRepoId) return;
    setEvaluating(true);
    setEvalError(null);
    setEvalResult(null);
    try {
      const res = await api.runEvaluation(evalRepoId);
      setEvalResult(res);
    } catch (err) {
      setEvalError(err instanceof ApiError ? err.message : "Evaluation failed.");
    } finally {
      setEvaluating(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Settings & Evaluation</h1>
          <p className="text-sm text-zinc-400">
            API configuration health, model stack, security posture, and RAGAS quality metrics.
          </p>
        </div>
        <button
          type="button"
          onClick={loadStatus}
          className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-2 text-xs font-medium text-zinc-200 hover:bg-white/10"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh Status
        </button>
      </div>

      {/* API Keys & Rate Limit Status */}
      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded-2xl border border-white/[0.07] bg-[#0b0f17]/90 p-6 space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <KeyRound className="h-4 w-4 text-cyan-400" />
            <span>Environment Secrets Status</span>
          </div>

          <div className="space-y-3 text-xs">
            <div className="flex items-center justify-between rounded-xl border border-white/[0.07] bg-[#070a10] p-3">
              <div>
                <div className="font-mono text-zinc-200">OPENAI_API_KEY</div>
                <div className="text-[11px] text-zinc-500">
                  Required for OpenAI LLM answers & RAGAS evaluation
                </div>
              </div>
              {status?.openai_configured ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-1 font-medium text-emerald-300">
                  <CheckCircle2 className="h-3.5 w-3.5" /> Configured
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-1 font-medium text-amber-300">
                  <AlertCircle className="h-3.5 w-3.5" /> Missing in .env
                </span>
              )}
            </div>

            <div className="flex items-center justify-between rounded-xl border border-white/[0.07] bg-[#070a10] p-3">
              <div>
                <div className="font-mono text-zinc-200">GITHUB_TOKEN</div>
                <div className="text-[11px] text-zinc-500">
                  Optional: 5,000 req/hr limit & private repo access
                </div>
              </div>
              {status?.github_token_configured ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-1 font-medium text-emerald-300">
                  <CheckCircle2 className="h-3.5 w-3.5" /> Configured
                </span>
              ) : (
                <span className="rounded-full bg-white/[0.06] px-2.5 py-1 text-zinc-400">
                  Public Mode
                </span>
              )}
            </div>

            {status?.github_rate_limit && (
              <div className="flex items-center justify-between rounded-xl border border-white/[0.07] bg-[#070a10] p-3">
                <span className="text-zinc-400">GitHub API Rate Limit</span>
                <span className="font-mono text-zinc-200">
                  {status.github_rate_limit.remaining ?? "?"} /{" "}
                  {status.github_rate_limit.limit ?? "?"} remaining
                </span>
              </div>
            )}
          </div>

          <div className="rounded-xl border border-white/[0.07] bg-[#06080d] p-3 text-[11px] leading-relaxed text-zinc-400">
            <strong className="text-zinc-200">Security note:</strong> API keys are stored
            exclusively in the root <code className="text-cyan-300">.env</code> file on the
            backend and are never sent to or stored in browser code.
          </div>
        </div>

        {/* Model & Architecture Stack */}
        <div className="rounded-2xl border border-white/[0.07] bg-[#0b0f17]/90 p-6 space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Cpu className="h-4 w-4 text-emerald-400" />
            <span>Model & Pipeline Configuration</span>
          </div>

          <div className="space-y-2.5 text-xs">
            <div className="flex justify-between rounded-xl border border-white/[0.07] bg-[#070a10] p-3">
              <span className="text-zinc-400">Chat LLM (LangChain)</span>
              <span className="font-mono text-cyan-300">{status?.chat_model || "..."}</span>
            </div>
            <div className="flex justify-between rounded-xl border border-white/[0.07] bg-[#070a10] p-3">
              <span className="text-zinc-400">Embedding Space</span>
              <span className="font-mono text-emerald-300">
                {status ? `${status.embedding_provider}: ${status.embedding_model}` : "..."}
              </span>
            </div>
            <div className="flex justify-between rounded-xl border border-white/[0.07] bg-[#070a10] p-3">
              <span className="text-zinc-400">Vector + Hybrid Engine</span>
              <span className="font-mono text-zinc-200">FAISS (IndexFlatIP) + BM25 RRF</span>
            </div>
            <div className="flex justify-between rounded-xl border border-white/[0.07] bg-[#070a10] p-3">
              <span className="text-zinc-400">Orchestration</span>
              <span className="font-mono text-zinc-200">LangGraph StateGraph</span>
            </div>
          </div>

          <div className="flex items-center gap-2 text-[11px] text-emerald-300/90">
            <ShieldCheck className="h-4 w-4 shrink-0" />
            <span>
              Prompt-injection delimiter guard & untrusted code isolation active.
            </span>
          </div>
        </div>
      </div>

      {/* RAGAS Evaluation Module */}
      <div className="rounded-2xl border border-white/[0.07] bg-[#0b0f17]/90 p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <FlaskConical className="h-5 w-5 text-emerald-400" />
            <div>
              <h2 className="font-display text-base font-semibold text-white">
                RAGAS Evaluation Suite
              </h2>
              <p className="text-xs text-zinc-400">
                Computes real Faithfulness & Answer Relevancy scores via RAGAS on live
                repository queries (requires OPENAI_API_KEY).
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <select
              value={evalRepoId}
              onChange={(e) => setEvalRepoId(e.target.value)}
              disabled={repositories.length === 0}
              className="rounded-xl border border-white/10 bg-[#06080d] px-3 py-2 font-mono text-xs text-zinc-200 outline-none"
            >
              {repositories.length === 0 ? (
                <option value="">No repositories indexed</option>
              ) : (
                repositories.map((r) => (
                  <option key={r.repo_id} value={r.repo_id}>
                    {r.full_name}
                  </option>
                ))
              )}
            </select>
            <button
              type="button"
              onClick={handleRunEval}
              disabled={evaluating || !evalRepoId}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
            >
              {evaluating ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Running RAGAS...
                </>
              ) : (
                <>
                  <FlaskConical className="h-3.5 w-3.5" />
                  Run Evaluation
                </>
              )}
            </button>
          </div>
        </div>

        {evalError && (
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs text-amber-200">
            {evalError}
          </div>
        )}

        {evalResult && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {Object.entries(evalResult.metrics).map(([metric, val]) => (
                <div
                  key={metric}
                  className="rounded-xl border border-white/[0.07] bg-[#070a10] p-3.5"
                >
                  <div className="text-[11px] uppercase tracking-wider text-zinc-400">
                    {metric.replace("_", " ")}
                  </div>
                  <div className="mt-1 font-mono text-xl font-bold text-emerald-400">
                    {val !== null ? val.toFixed(3) : "N/A"}
                  </div>
                </div>
              ))}
            </div>
            <div className="text-xs text-zinc-400">
              {evalResult.note} (Total eval time: {(evalResult.evaluation_time_ms / 1000).toFixed(2)}s)
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
