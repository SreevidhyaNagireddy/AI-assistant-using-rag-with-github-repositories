import React from "react";
import {
  ArrowRight,
  Binary,
  Bot,
  Code2,
  Cpu,
  Database,
  FileSearch,
  GitBranch,
  Layers,
  ShieldCheck,
  Sparkles,
  Zap,
} from "lucide-react";
import type { PageView } from "../types/api";

interface LandingPageProps {
  onNavigate: (page: PageView) => void;
  indexedCount: number;
}

export const LandingPage: React.FC<LandingPageProps> = ({
  onNavigate,
  indexedCount,
}) => {
  const features = [
    {
      icon: Code2,
      title: "Tree-sitter AST Parsing",
      description:
        "Parses Python, TypeScript, JavaScript, Java, Go, Rust, C/C++ into true syntax trees—extracting functions, classes, methods, imports, and exact line numbers.",
      accent: "text-cyan-400 bg-cyan-500/10 border-cyan-500/25",
    },
    {
      icon: Database,
      title: "FAISS + BM25 Hybrid Search",
      description:
        "Combines dense semantic embeddings in persistent FAISS indexes with BM25 identifier-split keyword matching and Reciprocal Rank Fusion (RRF).",
      accent: "text-emerald-400 bg-emerald-500/10 border-emerald-500/25",
    },
    {
      icon: Layers,
      title: "LangGraph RAG Orchestration",
      description:
        "Stateful graph workflow that retrieves chunks, evaluates context sufficiency, guards against hallucination, and cites exact source files and lines.",
      accent: "text-sky-400 bg-sky-500/10 border-sky-500/25",
    },
    {
      icon: ShieldCheck,
      title: "Security & Grounding First",
      description:
        "Strict GitHub HTTPS validation, zero execution of repository code, prompt-injection delimiter isolation, and server-side API key management.",
      accent: "text-amber-400 bg-amber-500/10 border-amber-500/25",
    },
  ];

  const steps = [
    {
      step: "01",
      title: "Connect Repository",
      detail: "Enter any public GitHub URL (or private repo with token). Archive download uses minimal API calls.",
      icon: GitBranch,
    },
    {
      step: "02",
      title: "AST-Aware Chunking",
      detail: "Tree-sitter builds syntax trees per file to preserve clean function and class boundaries with line numbers.",
      icon: Binary,
    },
    {
      step: "03",
      title: "Vector & Symbol Indexing",
      detail: "Code chunks are embedded into a consistent vector space, stored in FAISS, and paired with BM25 symbol tokens.",
      icon: Zap,
    },
    {
      step: "04",
      title: "Grounded AI Q&A",
      detail: "Ask architectural or symbol-level questions and inspect verified source references right alongside the answer.",
      icon: FileSearch,
    },
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-12 py-4">
      {/* Hero Section */}
      <section className="relative overflow-hidden rounded-3xl border border-white/[0.08] bg-gradient-to-br from-[#0e1420] via-[#0a0e17] to-[#07090f] p-8 md:p-12 shadow-2xl">
        <div className="pointer-events-none absolute -top-24 -right-24 h-72 w-72 rounded-full bg-cyan-500/15 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 -left-24 h-72 w-72 rounded-full bg-emerald-500/10 blur-3xl" />

        <div className="relative z-10 max-w-3xl space-y-6">
          <div className="inline-flex items-center gap-2 rounded-full border border-cyan-500/30 bg-cyan-500/10 px-3.5 py-1 font-mono text-[11px] font-medium text-cyan-300">
            <Sparkles className="h-3.5 w-3.5" />
            <span>AI Code Intelligence • Tree-sitter • FAISS • LangGraph</span>
          </div>

          <div className="flex items-center gap-3.5">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-cyan-400 to-emerald-500 shadow-lg shadow-cyan-500/20">
              <Cpu className="h-6 w-6 text-slate-950" />
            </div>
            <h1 className="font-display text-3xl font-bold tracking-tight text-white sm:text-5xl">
              CodeRAG Studio
            </h1>
          </div>

          <p className="text-base leading-relaxed text-zinc-300 sm:text-lg">
            Connect any GitHub repository, parse its codebase into AST-aware function and
            class structures with Tree-sitter, index vectors in FAISS, and ask
            natural-language questions answered strictly from real source code with
            clickable file & line citations.
          </p>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => onNavigate("connect")}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 to-emerald-500 px-5 py-3 text-sm font-bold text-slate-950 shadow-lg shadow-cyan-500/20 transition hover:brightness-110 active:scale-[0.99]"
            >
              <span>Connect Repository</span>
              <ArrowRight className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => onNavigate(indexedCount > 0 ? "chat" : "dashboard")}
              className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-5 py-3 text-sm font-semibold text-zinc-200 transition hover:border-cyan-500/40 hover:bg-white/[0.08]"
            >
              <Bot className="h-4 w-4 text-cyan-400" />
              <span>{indexedCount > 0 ? "Open AI Code Chat" : "View Dashboard"}</span>
            </button>
          </div>
        </div>
      </section>

      {/* Core Capabilities */}
      <section className="space-y-4">
        <div>
          <h2 className="font-display text-xl font-semibold text-white">Platform Architecture</h2>
          <p className="text-sm text-zinc-400">
            Production-grade RAG stack built for code comprehension without hallucination.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          {features.map((feat) => {
            const Icon = feat.icon;
            return (
              <div
                key={feat.title}
                className="rounded-2xl border border-white/[0.07] bg-[#0b0f17]/90 p-6 transition hover:border-cyan-500/30"
              >
                <div
                  className={`mb-4 inline-flex h-10 w-10 items-center justify-center rounded-xl border ${feat.accent}`}
                >
                  <Icon className="h-5 w-5" />
                </div>
                <h3 className="font-display text-base font-semibold text-white">{feat.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-zinc-400">
                  {feat.description}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      {/* How It Works */}
      <section className="space-y-4">
        <div>
          <h2 className="font-display text-xl font-semibold text-white">How It Works</h2>
          <p className="text-sm text-zinc-400">
            End-to-end indexing and retrieval flow from GitHub repository to grounded citations.
          </p>
        </div>

        <div className="grid gap-4 md:grid-cols-4">
          {steps.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.step}
                className="relative rounded-2xl border border-white/[0.07] bg-[#0b0f17]/90 p-5 transition hover:border-white/15"
              >
                <div className="mb-3 flex items-center justify-between">
                  <span className="font-mono text-xs font-bold text-cyan-400">
                    STEP {item.step}
                  </span>
                  <Icon className="h-4 w-4 text-zinc-500" />
                </div>
                <h3 className="font-display text-sm font-semibold text-white">{item.title}</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
                  {item.detail}
                </p>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
