import React, { useCallback, useEffect, useState } from "react";
import { Menu } from "lucide-react";
import { Sidebar } from "./components/Sidebar";
import { ChatPage } from "./pages/ChatPage";
import { ConnectRepoPage } from "./pages/ConnectRepoPage";
import { DashboardPage } from "./pages/DashboardPage";
import { ExplorerPage } from "./pages/ExplorerPage";
import { LandingPage } from "./pages/LandingPage";
import { SettingsPage } from "./pages/SettingsPage";
import { api } from "./services/api";
import type { HealthResponse, PageView, RepositorySummary } from "./types/api";

export function App() {
  const [activePage, setActivePage] = useState<PageView>("landing");
  const [repositories, setRepositories] = useState<RepositorySummary[]>([]);
  const [activeRepoId, setActiveRepoId] = useState<string | null>(null);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [supportedLanguages, setSupportedLanguages] = useState<string[]>([]);
  const [mobileOpen, setMobileOpen] = useState(false);

  const [explorerFile, setExplorerFile] = useState<string | null>(null);
  const [explorerRange, setExplorerRange] = useState<[number, number] | null>(null);

  const refreshData = useCallback(async () => {
    try {
      const [h, repos, settingsStatus] = await Promise.all([
        api.health(),
        api.listRepositories(),
        api.getSettingsStatus().catch(() => null),
      ]);
      setHealth(h);
      setRepositories(repos);
      if (settingsStatus) {
        setSupportedLanguages(settingsStatus.supported_languages);
      }
      setActiveRepoId((prev) => {
        if (prev && repos.some((r) => r.repo_id === prev)) return prev;
        return repos[0]?.repo_id || null;
      });
    } catch {
      setHealth(null);
    }
  }, []);

  useEffect(() => {
    refreshData();
  }, [refreshData]);

  const handleRepoIndexed = (repo: RepositorySummary) => {
    setRepositories((prev) => {
      const filtered = prev.filter((r) => r.repo_id !== repo.repo_id);
      return [repo, ...filtered];
    });
    setActiveRepoId(repo.repo_id);
    refreshData();
  };

  const handleDeleteRepo = async (repoId: string) => {
    await api.deleteRepository(repoId);
    await refreshData();
  };

  const handleOpenCitationInExplorer = (
    filePath: string,
    range: [number, number]
  ) => {
    setExplorerFile(filePath);
    setExplorerRange(range);
    setActivePage("explorer");
  };

  return (
    <div className="flex min-h-screen bg-[#06080d] text-zinc-100">
      <Sidebar
        activePage={activePage}
        onNavigate={setActivePage}
        repositories={repositories}
        activeRepoId={activeRepoId}
        onSelectRepo={(id) => {
          setActiveRepoId(id);
          setExplorerFile(null);
          setExplorerRange(null);
        }}
        health={health}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Mobile Bar */}
        <header className="flex items-center justify-between border-b border-white/[0.07] bg-[#0a0d14]/90 backdrop-blur-md px-4 py-3 lg:hidden">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className="rounded-lg border border-white/10 p-2 text-zinc-300 hover:bg-white/5"
          >
            <Menu className="h-5 w-5" />
          </button>
          <span className="font-display text-sm font-bold text-white">CodeRAG Studio</span>
          <span
            className={`h-2.5 w-2.5 rounded-full ${
              health?.status === "ok" ? "bg-emerald-400" : "bg-rose-400"
            }`}
          />
        </header>

        <main className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8">
          {activePage === "landing" && (
            <LandingPage
              onNavigate={setActivePage}
              indexedCount={repositories.length}
            />
          )}
          {activePage === "dashboard" && (
            <DashboardPage
              repositories={repositories}
              activeRepoId={activeRepoId}
              onSelectRepo={setActiveRepoId}
              onNavigate={setActivePage}
              onDeleteRepo={handleDeleteRepo}
              supportedLanguages={supportedLanguages}
            />
          )}
          {activePage === "connect" && (
            <ConnectRepoPage
              onIndexed={handleRepoIndexed}
              onNavigate={setActivePage}
            />
          )}
          {activePage === "chat" && (
            <ChatPage
              repositories={repositories}
              activeRepoId={activeRepoId}
              onSelectRepo={setActiveRepoId}
              onNavigate={setActivePage}
              onOpenCitationInExplorer={handleOpenCitationInExplorer}
            />
          )}
          {activePage === "explorer" && (
            <ExplorerPage
              repositories={repositories}
              activeRepoId={activeRepoId}
              onSelectRepo={setActiveRepoId}
              onNavigate={setActivePage}
              initialFilePath={explorerFile}
              initialHighlightRange={explorerRange}
            />
          )}
          {activePage === "settings" && (
            <SettingsPage
              repositories={repositories}
              activeRepoId={activeRepoId}
            />
          )}
        </main>
      </div>
    </div>
  );
}

export default App;
