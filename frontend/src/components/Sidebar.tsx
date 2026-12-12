import React from "react";
import {
  BookOpen,
  Code2,
  Cpu,
  FolderGit2,
  GitBranch,
  Home,
  LayoutDashboard,
  MessageSquareCode,
  PlusCircle,
  Settings,
  X,
} from "lucide-react";
import type { HealthResponse, PageView, RepositorySummary } from "../types/api";
import { DOCS_URL } from "../services/api";

interface SidebarProps {
  activePage: PageView;
  onNavigate: (page: PageView) => void;
  repositories: RepositorySummary[];
  activeRepoId: string | null;
  onSelectRepo: (repoId: string) => void;
  health: HealthResponse | null;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV_ITEMS: Array<{
  id: PageView;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "landing", label: "Overview", icon: Home },
  { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { id: "connect", label: "Connect Repo", icon: PlusCircle },
  { id: "chat", label: "AI Code Chat", icon: MessageSquareCode },
  { id: "explorer", label: "Code Explorer", icon: Code2 },
  { id: "settings", label: "Settings & Eval", icon: Settings },
];

export const Sidebar: React.FC<SidebarProps> = ({
  activePage,
  onNavigate,
  repositories,
  activeRepoId,
  onSelectRepo,
  health,
  mobileOpen,
  onCloseMobile,
}) => {
  const sidebarBody = (
    <div className="flex h-full flex-col border-r border-white/[0.07] bg-[#0a0d14]/95 backdrop-blur-xl text-zinc-200">
      {/* Brand header */}
      <div className="flex items-center justify-between border-b border-white/[0.07] px-4 py-4">
        <button
          type="button"
          onClick={() => {
            onNavigate("landing");
            onCloseMobile();
          }}
          className="flex items-center gap-2.5 text-left group"
        >
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-cyan-500 to-emerald-500 shadow-lg shadow-cyan-500/20 transition group-hover:scale-105">
            <Cpu className="h-5 w-5 text-slate-950" />
          </div>
          <div>
            <div className="font-display text-sm font-bold tracking-tight text-white">
              CodeRAG Studio
            </div>
            <div className="font-mono text-[10px] text-cyan-400/80">
              AST • FAISS • LangGraph
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={onCloseMobile}
          className="rounded-lg p-1 text-zinc-400 hover:bg-white/5 hover:text-white lg:hidden"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Primary Nav */}
      <nav className="space-y-1 px-3 py-4">
        <div className="px-2 pb-1.5 text-[10px] font-semibold uppercase tracking-widest text-zinc-500">
          Navigation
        </div>
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activePage === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onNavigate(item.id);
                onCloseMobile();
              }}
              className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-[13px] font-medium transition ${
                active
                  ? "bg-gradient-to-r from-cyan-500/15 to-emerald-500/10 text-cyan-300 border border-cyan-500/30 shadow-sm"
                  : "text-zinc-400 border border-transparent hover:bg-white/[0.04] hover:text-zinc-100"
              }`}
            >
              <Icon
                className={`h-4 w-4 ${active ? "text-cyan-400" : "text-zinc-500"}`}
              />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Active Repository Selector */}
      <div className="flex-1 overflow-y-auto border-t border-white/[0.07] px-3 py-4">
        <div className="mb-2 flex items-center justify-between px-2">
          <span className="text-[10px] font-semibold uppercase tracking-widest text-zinc-500">
            Repositories ({repositories.length})
          </span>
          <button
            type="button"
            onClick={() => {
              onNavigate("connect");
              onCloseMobile();
            }}
            className="text-[11px] font-semibold text-cyan-400 hover:text-cyan-300"
          >
            + Connect
          </button>
        </div>

        {repositories.length === 0 ? (
          <div className="rounded-xl border border-dashed border-white/10 bg-white/[0.02] p-3 text-xs text-zinc-500">
            No repositories indexed yet. Connect a GitHub URL to begin.
          </div>
        ) : (
          <div className="space-y-1">
            {repositories.map((repo) => {
              const selected = repo.repo_id === activeRepoId;
              return (
                <button
                  key={repo.repo_id}
                  type="button"
                  onClick={() => {
                    onSelectRepo(repo.repo_id);
                    onCloseMobile();
                  }}
                  className={`flex w-full items-start gap-2.5 rounded-xl px-2.5 py-2 text-left transition ${
                    selected
                      ? "bg-white/[0.06] text-white border border-white/15"
                      : "text-zinc-400 border border-transparent hover:bg-white/[0.03] hover:text-zinc-200"
                  }`}
                >
                  <FolderGit2
                    className={`mt-0.5 h-4 w-4 shrink-0 ${
                      selected ? "text-emerald-400" : "text-zinc-500"
                    }`}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-mono text-xs font-medium">
                      {repo.full_name}
                    </div>
                    <div className="mt-0.5 flex items-center gap-2 text-[10px] text-zinc-500">
                      <span className="flex items-center gap-0.5">
                        <GitBranch className="h-2.5 w-2.5" />
                        {repo.default_branch}
                      </span>
                      <span>{repo.total_files} files</span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Footer status */}
      <div className="border-t border-white/[0.07] p-3 text-xs">
        <div className="rounded-xl border border-white/[0.07] bg-[#0e131d] p-2.5 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-zinc-400">Backend API</span>
            <span className="inline-flex items-center gap-1.5 font-medium">
              <span
                className={`h-2 w-2 rounded-full ${
                  health?.status === "ok"
                    ? "bg-emerald-400 shadow-[0_0_8px_#34d399]"
                    : "bg-rose-400"
                }`}
              />
              <span className={health?.status === "ok" ? "text-emerald-400" : "text-rose-400"}>
                {health?.status === "ok" ? "Online" : "Offline"}
              </span>
            </span>
          </div>
          <div className="flex items-center justify-between text-[11px] text-zinc-500">
            <span>OpenAI LLM</span>
            <span className={health?.openai_configured ? "text-emerald-400" : "text-amber-400"}>
              {health?.openai_configured ? "Configured" : "Key Needed"}
            </span>
          </div>
          <a
            href={DOCS_URL}
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-1.5 pt-1 text-[11px] text-cyan-400 hover:text-cyan-300"
          >
            <BookOpen className="h-3 w-3" />
            <span>Swagger API Docs</span>
          </a>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden w-64 shrink-0 lg:block">{sidebarBody}</aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/75 backdrop-blur-xs"
            onClick={onCloseMobile}
          />
          <aside className="relative z-10 w-72 max-w-[85vw]">{sidebarBody}</aside>
        </div>
      )}
    </>
  );
};
