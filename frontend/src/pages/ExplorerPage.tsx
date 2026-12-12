import React, { useEffect, useMemo, useState } from "react";
import {
  Braces,
  Code2,
  FileCode,
  FolderGit2,
  Loader2,
  Search,
  Sparkles,
} from "lucide-react";
import { CodeBlock } from "../components/CodeBlock";
import { api, ApiError } from "../services/api";
import type {
  FileContentResponse,
  PageView,
  RepoFileInfo,
  RepositorySummary,
  SearchHit,
} from "../types/api";

interface ExplorerPageProps {
  repositories: RepositorySummary[];
  activeRepoId: string | null;
  onSelectRepo: (repoId: string) => void;
  onNavigate: (page: PageView) => void;
  initialFilePath?: string | null;
  initialHighlightRange?: [number, number] | null;
}

export const ExplorerPage: React.FC<ExplorerPageProps> = ({
  repositories,
  activeRepoId,
  onSelectRepo,
  onNavigate,
  initialFilePath,
  initialHighlightRange,
}) => {
  const activeRepo =
    repositories.find((r) => r.repo_id === activeRepoId) || repositories[0] || null;

  const [files, setFiles] = useState<RepoFileInfo[]>([]);
  const [filterText, setFilterText] = useState("");
  const [selectedPath, setSelectedPath] = useState<string | null>(initialFilePath || null);
  const [fileContent, setFileContent] = useState<FileContentResponse | null>(null);
  const [highlightRange, setHighlightRange] = useState<[number, number] | null>(
    initialHighlightRange || null
  );
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [loadingContent, setLoadingContent] = useState(false);

  // Direct Hybrid FAISS+BM25 Search
  const [searchQuery, setSearchQuery] = useState("");
  const [searchHits, setSearchHits] = useState<SearchHit[] | null>(null);
  const [searchTimeMs, setSearchTimeMs] = useState<number | null>(null);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (initialFilePath) {
      setSelectedPath(initialFilePath);
      setHighlightRange(initialHighlightRange || null);
    }
  }, [initialFilePath, initialHighlightRange]);

  useEffect(() => {
    if (!activeRepo) return;
    let cancelled = false;
    setLoadingFiles(true);
    setSearchHits(null);
    setError(null);
    api
      .getRepositoryFiles(activeRepo.repo_id)
      .then((res) => {
        if (cancelled) return;
        setFiles(res.files);
        if (!initialFilePath && res.files.length > 0) {
          setSelectedPath(res.files[0].path);
          setHighlightRange(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof ApiError ? err.message : "Failed to list files.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingFiles(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeRepo?.repo_id]);

  useEffect(() => {
    if (!activeRepo || !selectedPath) {
      setFileContent(null);
      return;
    }
    let cancelled = false;
    setLoadingContent(true);
    api
      .getFileContent(activeRepo.repo_id, selectedPath)
      .then((res) => {
        if (!cancelled) setFileContent(res);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof ApiError ? err.message : "Failed to load file content.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingContent(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeRepo?.repo_id, selectedPath]);

  const filteredFiles = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return files;
    return files.filter(
      (f) =>
        f.path.toLowerCase().includes(q) ||
        f.symbols.some((s) => s.name.toLowerCase().includes(q))
    );
  }, [files, filterText]);

  const handleHybridSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRepo || !searchQuery.trim()) return;
    setSearching(true);
    setError(null);
    try {
      const res = await api.searchCode(activeRepo.repo_id, searchQuery.trim(), 8);
      setSearchHits(res.hits);
      setSearchTimeMs(res.query_time_ms);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Code search failed.");
    } finally {
      setSearching(false);
    }
  };

  if (!activeRepo) {
    return (
      <div className="mx-auto max-w-2xl rounded-2xl border border-dashed border-white/10 bg-[#0b0f17]/90 p-10 text-center">
        <FolderGit2 className="mx-auto h-12 w-12 text-zinc-600" />
        <h2 className="font-display mt-4 text-lg font-semibold text-white">No Repository Indexed</h2>
        <p className="mt-1.5 text-sm text-zinc-400">
          Index a GitHub repository to explore its source files and Tree-sitter AST symbols.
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
    <div className="mx-auto max-w-7xl space-y-4">
      {/* Header + Hybrid Search Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-[#0b0f17]/90 p-4">
        <div className="flex items-center gap-3">
          <Code2 className="h-5 w-5 text-cyan-400" />
          <div>
            <div className="flex items-center gap-2">
              <h1 className="font-display text-base font-bold text-white">Code & AST Explorer</h1>
              <select
                value={activeRepo.repo_id}
                onChange={(e) => {
                  setSelectedPath(null);
                  onSelectRepo(e.target.value);
                }}
                className="rounded-lg border border-white/10 bg-[#06080d] px-2.5 py-1 font-mono text-xs text-cyan-300 outline-none"
              >
                {repositories.map((r) => (
                  <option key={r.repo_id} value={r.repo_id}>
                    {r.full_name}
                  </option>
                ))}
              </select>
            </div>
            <p className="text-[11px] text-zinc-500">
              Inspect Tree-sitter extracted functions, classes, and test hybrid FAISS+BM25 retrieval
            </p>
          </div>
        </div>

        <form onSubmit={handleHybridSearch} className="flex w-full sm:w-auto items-center gap-2">
          <div className="relative flex-1 sm:w-80">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-zinc-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Semantic + symbol search (FAISS + BM25)..."
              className="w-full rounded-xl border border-white/10 bg-[#06080d] py-2 pl-9 pr-3 text-xs text-white placeholder-zinc-500 outline-none focus:border-cyan-500"
            />
          </div>
          <button
            type="submit"
            disabled={searching || !searchQuery.trim()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
          >
            {searching ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
            Search
          </button>
        </form>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
          {error}
        </div>
      )}

      {/* Search Results Drawer */}
      {searchHits && (
        <div className="rounded-2xl border border-cyan-500/30 bg-[#0c131f] p-4 space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-cyan-300">
              Hybrid Retrieval Results ({searchHits.length} hits in {searchTimeMs?.toFixed(1)} ms)
            </span>
            <button
              type="button"
              onClick={() => setSearchHits(null)}
              className="text-zinc-400 hover:text-white"
            >
              Close Results
            </button>
          </div>
          <div className="grid gap-2.5 md:grid-cols-2">
            {searchHits.map((hit) => (
              <button
                key={hit.chunk_id}
                type="button"
                onClick={() => {
                  setSelectedPath(hit.file_path);
                  setHighlightRange([hit.line_start, hit.line_end]);
                }}
                className="rounded-xl border border-white/[0.08] bg-[#070a10] p-3 text-left transition hover:border-cyan-500/50"
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="truncate font-mono text-white">{hit.file_path}</span>
                  <span className="shrink-0 font-mono text-[10px] text-emerald-400">
                    vec {hit.vector_score.toFixed(2)} | bm25 {hit.bm25_score.toFixed(2)}
                  </span>
                </div>
                <div className="mt-1 flex items-center gap-2 text-[11px] text-cyan-300">
                  <span>
                    {hit.symbol_kind}: {hit.symbol_name}
                  </span>
                  <span className="text-zinc-500">
                    L{hit.line_start}-{hit.line_end}
                  </span>
                  <span className="text-zinc-500">• {hit.match_reason}</span>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* 3-Column Explorer Layout */}
      <div className="grid gap-4 lg:grid-cols-12">
        {/* File List */}
        <div className="flex h-[680px] flex-col rounded-2xl border border-white/[0.07] bg-[#0b0f17]/90 lg:col-span-3 overflow-hidden">
          <div className="border-b border-white/[0.07] p-3">
            <input
              type="text"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder="Filter files or symbols..."
              className="w-full rounded-lg border border-white/[0.08] bg-[#06080d] px-3 py-1.5 text-xs text-white placeholder-zinc-500 outline-none focus:border-cyan-500"
            />
          </div>
          <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
            {loadingFiles ? (
              <div className="flex items-center justify-center py-8 text-xs text-zinc-400">
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Loading files...
              </div>
            ) : (
              filteredFiles.map((f) => {
                const active = f.path === selectedPath;
                return (
                  <button
                    key={f.path}
                    type="button"
                    onClick={() => {
                      setSelectedPath(f.path);
                      setHighlightRange(null);
                    }}
                    className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs transition ${
                      active
                        ? "bg-cyan-500/15 text-cyan-200 border border-cyan-500/30"
                        : "text-zinc-400 border border-transparent hover:bg-white/[0.04] hover:text-zinc-200"
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <FileCode className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
                      <span className="truncate font-mono text-[11px]">{f.path}</span>
                    </div>
                    <span className="ml-2 shrink-0 text-[10px] text-zinc-500">
                      {f.symbols.length}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Source Code Viewer */}
        <div className="flex h-[680px] flex-col rounded-2xl border border-white/[0.07] bg-[#0b0f17]/90 lg:col-span-6 overflow-hidden">
          {loadingContent ? (
            <div className="flex flex-1 items-center justify-center text-sm text-zinc-400">
              <Loader2 className="mr-2 h-5 w-5 animate-spin text-cyan-400" />
              Loading source code...
            </div>
          ) : fileContent ? (
            <div className="flex-1 overflow-auto p-3">
              <CodeBlock
                code={fileContent.content}
                language={fileContent.language}
                title={`${fileContent.path} (${fileContent.line_count} lines)`}
                highlightRange={highlightRange}
                maxHeightClass="max-h-[610px]"
              />
            </div>
          ) : (
            <div className="flex flex-1 items-center justify-center text-xs text-zinc-500">
              Select a file on the left to inspect its AST chunks and source code.
            </div>
          )}
        </div>

        {/* AST Symbols Panel */}
        <div className="flex h-[680px] flex-col rounded-2xl border border-white/[0.07] bg-[#0b0f17]/90 lg:col-span-3 overflow-hidden">
          <div className="flex items-center gap-2 border-b border-white/[0.07] px-4 py-3 text-xs font-semibold text-white">
            <Braces className="h-4 w-4 text-emerald-400" />
            <span>Extracted AST Symbols</span>
          </div>
          <div className="flex-1 overflow-y-auto p-3 space-y-2">
            {!fileContent || fileContent.symbols.length === 0 ? (
              <p className="text-xs text-zinc-500">
                No named functions or classes extracted for this file.
              </p>
            ) : (
              fileContent.symbols.map((sym, idx) => (
                <button
                  key={`${sym.name}-${sym.line_start}-${idx}`}
                  type="button"
                  onClick={() => setHighlightRange([sym.line_start, sym.line_end])}
                  className="w-full rounded-xl border border-white/[0.07] bg-[#070a10] p-2.5 text-left transition hover:border-emerald-500/40"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-mono text-xs font-semibold text-white">
                      {sym.parent ? `${sym.parent}.${sym.name}` : sym.name}
                    </span>
                    <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
                      {sym.kind}
                    </span>
                  </div>
                  <div className="mt-1 font-mono text-[10px] text-zinc-500">
                    Lines {sym.line_start}-{sym.line_end}
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
