import React from "react";
import {
  Boxes,
  Clock,
  Code2,
  ExternalLink,
  FileCode,
  FolderGit2,
  GitFork,
  MessageSquareCode,
  PlusCircle,
  Star,
  Trash2,
} from "lucide-react";
import type { PageView, RepositorySummary } from "../types/api";

interface DashboardPageProps {
  repositories: RepositorySummary[];
  activeRepoId: string | null;
  onSelectRepo: (repoId: string) => void;
  onNavigate: (page: PageView) => void;
  onDeleteRepo: (repoId: string) => Promise<void>;
  supportedLanguages: string[];
}

export const DashboardPage: React.FC<DashboardPageProps> = ({
  repositories,
  activeRepoId,
  onSelectRepo,
  onNavigate,
  onDeleteRepo,
  supportedLanguages,
}) => {
  const totalFiles = repositories.reduce((sum, r) => sum + r.total_files, 0);
  const totalChunks = repositories.reduce((sum, r) => sum + r.total_chunks, 0);
  const totalSymbols = repositories.reduce((sum, r) => sum + r.total_symbols, 0);

  const activeRepo =
    repositories.find((r) => r.repo_id === activeRepoId) || repositories[0] || null;

  const languageTotals = React.useMemo(() => {
    const counts: Record<string, number> = {};
    const targetList = activeRepo ? [activeRepo] : repositories;
    for (const r of targetList) {
      for (const [lang, cnt] of Object.entries(r.languages || {})) {
        counts[lang] = (counts[lang] || 0) + cnt;
      }
    }
    return Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8);
  }, [activeRepo, repositories]);

  const maxLangCount = languageTotals[0]?.[1] || 1;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Developer Dashboard</h1>
          <p className="text-sm text-zinc-400">
            Overview of indexed repositories, AST structures, vector chunks, and language coverage.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate("connect")}
          className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 to-emerald-500 px-4 py-2.5 text-sm font-bold text-slate-950 transition hover:brightness-110"
        >
          <PlusCircle className="h-4 w-4" />
          <span>Index Repository</span>
        </button>
      </div>

      {/* KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-white/[0.07] bg-[#0b0f17]/90 p-5">
          <div className="flex items-center justify-between text-zinc-400">
            <span className="text-xs font-medium uppercase tracking-wider">Repositories</span>
            <FolderGit2 className="h-4 w-4 text-cyan-400" />
          </div>
          <div className="font-display mt-3 text-3xl font-bold text-white">{repositories.length}</div>
          <div className="mt-1 text-xs text-zinc-500">Persistent FAISS indexes</div>
        </div>

        <div className="rounded-2xl border border-white/[0.07] bg-[#0b0f17]/90 p-5">
          <div className="flex items-center justify-between text-zinc-400">
            <span className="text-xs font-medium uppercase tracking-wider">Indexed Files</span>
            <FileCode className="h-4 w-4 text-emerald-400" />
          </div>
          <div className="font-display mt-3 text-3xl font-bold text-white">{totalFiles}</div>
          <div className="mt-1 text-xs text-zinc-500">Filtered source code files</div>
        </div>

        <div className="rounded-2xl border border-white/[0.07] bg-[#0b0f17]/90 p-5">
          <div className="flex items-center justify-between text-zinc-400">
            <span className="text-xs font-medium uppercase tracking-wider">AST Code Chunks</span>
            <Boxes className="h-4 w-4 text-sky-400" />
          </div>
          <div className="font-display mt-3 text-3xl font-bold text-white">{totalChunks}</div>
          <div className="mt-1 text-xs text-zinc-500">Tree-sitter structural chunks</div>
        </div>

        <div className="rounded-2xl border border-white/[0.07] bg-[#0b0f17]/90 p-5">
          <div className="flex items-center justify-between text-zinc-400">
            <span className="text-xs font-medium uppercase tracking-wider">Extracted Symbols</span>
            <Code2 className="h-4 w-4 text-amber-400" />
          </div>
          <div className="font-display mt-3 text-3xl font-bold text-white">{totalSymbols}</div>
          <div className="mt-1 text-xs text-zinc-500">Functions, classes & methods</div>
        </div>
      </div>

      {/* Active Repository Detail + Language Breakdown */}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="rounded-2xl border border-white/[0.07] bg-[#0b0f17]/90 p-6 lg:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-white">Recent Repositories</h2>
            <span className="text-xs text-zinc-500">
              Select a repo to chat or browse AST symbols
            </span>
          </div>

          {repositories.length === 0 ? (
            <div className="rounded-xl border border-dashed border-white/10 bg-[#070a10] p-8 text-center">
              <FolderGit2 className="mx-auto h-10 w-10 text-zinc-600" />
              <p className="mt-3 text-sm font-medium text-zinc-300">
                No repositories indexed yet
              </p>
              <p className="mt-1 text-xs text-zinc-500">
                Connect a public GitHub URL like https://github.com/tiangolo/fastapi
              </p>
              <button
                type="button"
                onClick={() => onNavigate("connect")}
                className="mt-4 inline-flex items-center gap-2 rounded-lg bg-cyan-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-cyan-400"
              >
                <PlusCircle className="h-3.5 w-3.5" />
                Connect GitHub Repository
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {repositories.map((repo) => {
                const isActive = activeRepo?.repo_id === repo.repo_id;
                return (
                  <div
                    key={repo.repo_id}
                    className={`rounded-xl border p-4 transition ${
                      isActive
                        ? "border-cyan-500/40 bg-cyan-500/[0.04]"
                        : "border-white/[0.07] bg-[#080b12] hover:border-white/15"
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => onSelectRepo(repo.repo_id)}
                            className="truncate font-mono text-sm font-semibold text-white hover:text-cyan-300"
                          >
                            {repo.full_name}
                          </button>
                          <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                            {repo.status}
                          </span>
                        </div>
                        {repo.description && (
                          <p className="mt-1 line-clamp-2 text-xs text-zinc-400">
                            {repo.description}
                          </p>
                        )}
                        <div className="mt-2.5 flex flex-wrap items-center gap-3 text-[11px] text-zinc-400">
                          <span className="flex items-center gap-1">
                            <Star className="h-3 w-3 text-amber-400" />
                            {repo.stars.toLocaleString()}
                          </span>
                          <span className="flex items-center gap-1">
                            <GitFork className="h-3 w-3 text-zinc-500" />
                            {repo.forks.toLocaleString()}
                          </span>
                          <span>{repo.total_files} files</span>
                          <span>{repo.total_chunks} chunks</span>
                          <span className="flex items-center gap-1">
                            <Clock className="h-3 w-3 text-zinc-500" />
                            {(repo.indexing_time_ms / 1000).toFixed(2)}s index
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            onSelectRepo(repo.repo_id);
                            onNavigate("chat");
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-cyan-400"
                        >
                          <MessageSquareCode className="h-3.5 w-3.5" />
                          Chat
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onSelectRepo(repo.repo_id);
                            onNavigate("explorer");
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.05] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-white/10"
                        >
                          <Code2 className="h-3.5 w-3.5" />
                          Explore
                        </button>
                        <a
                          href={repo.url}
                          target="_blank"
                          rel="noreferrer"
                          className="rounded-lg border border-white/[0.07] p-1.5 text-zinc-400 hover:border-white/15 hover:text-white"
                          title="Open on GitHub"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                        <button
                          type="button"
                          onClick={() => onDeleteRepo(repo.repo_id)}
                          className="rounded-lg border border-white/[0.07] p-1.5 text-zinc-500 hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-400"
                          title="Delete indexed repository"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Language distribution + supported AST languages */}
        <div className="space-y-6">
          <div className="rounded-2xl border border-white/[0.07] bg-[#0b0f17]/90 p-6">
            <h2 className="font-display text-base font-semibold text-white">
              {activeRepo ? `${activeRepo.name} Languages` : "Language Distribution"}
            </h2>
            <p className="mt-1 text-xs text-zinc-500">
              File counts across indexed source files
            </p>

            {languageTotals.length === 0 ? (
              <p className="mt-4 text-xs text-zinc-500">No language metrics yet.</p>
            ) : (
              <div className="mt-4 space-y-3">
                {languageTotals.map(([lang, count]) => {
                  const pct = Math.max(6, Math.round((count / maxLangCount) * 100));
                  return (
                    <div key={lang} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-mono text-zinc-300">{lang}</span>
                        <span className="text-zinc-400">{count} files</span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-white/[0.06]">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-cyan-500 to-emerald-500"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-white/[0.07] bg-[#0b0f17]/90 p-6">
            <h2 className="font-display text-sm font-semibold text-white">
              Tree-sitter AST Languages
            </h2>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {supportedLanguages.map((lang) => (
                <span
                  key={lang}
                  className="rounded-md border border-white/10 bg-white/[0.04] px-2 py-0.5 font-mono text-[11px] text-cyan-300"
                >
                  {lang}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
