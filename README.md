# CodeRAG Studio — AI Code Assistant with RAG over GitHub Repositories

An AI-powered code intelligence platform that connects to GitHub repositories, parses source files into AST-aware structures using **Tree-sitter**, indexes vector embeddings in **FAISS** alongside **BM25** keyword/symbol search, and orchestrates grounded answers with citations via **LangChain** and **LangGraph**.

---

## Key Features

- **Modern Developer UI (React + TypeScript + Tailwind CSS)**: Landing page, Dashboard, GitHub Repository Connection with live progress polling, AI Code Chat with syntax-highlighted code blocks & copy buttons, 3-pane Code & AST Explorer, and Settings & RAGAS Evaluation panel.
- **GitHub REST API Integration**: Validates HTTPS GitHub URLs, downloads repository archives in minimal API calls (respecting rate limits), filters binary/build/lock/node_modules files, and supports private repositories via `GITHUB_TOKEN`.
- **Tree-sitter AST Parsing**: Extracts classes, functions, methods, interfaces, structs, and imports across Python, JavaScript, TypeScript, TSX, Java, C, C++, Go, Rust, Ruby, PHP, C#, Kotlin, Scala, and Bash with exact file paths and line ranges.
- **Hybrid Retrieval (FAISS + BM25 + RRF)**: Normalizes code embeddings in persistent `faiss.IndexFlatIP` indexes, tokenizes snake_case/camelCase symbols for BM25, and fuses rankings using Reciprocal Rank Fusion (RRF) with exact symbol/filename boosting.
- **LangGraph RAG Pipeline**: Stateful graph (`retrieve_code` -> `evaluate_context` -> `generate_answer` / `insufficient_context` -> `finalize_citations`) that grounds answers strictly in retrieved source code and abstains when evidence is missing.
- **Security & Guardrails**: Server-side `.env` API key management, SSRF-safe GitHub URL validation, path-traversal protection, zero execution of retrieved code, and prompt-injection delimiter isolation.
- **Evaluation & Telemetry**: Separates indexing latency from query latency and integrates **RAGAS** (`faithfulness`, `answer_relevancy`, `context_precision`, `context_recall`).

---

## Project Structure

```text
.
├── backend/
│   ├── app/
│   │   ├── core/           # Configuration (.env) & security validation
│   │   ├── evaluation/     # RAGAS evaluation runner
│   │   ├── indexing/       # Tree-sitter AST parser & chunker
│   │   ├── models/         # Pydantic v2 request/response schemas
│   │   ├── rag/            # LangChain + LangGraph RAG workflow
│   │   ├── retrieval/      # Embeddings & Hybrid FAISS + BM25 index
│   │   ├── routes/         # FastAPI REST endpoints
│   │   ├── services/       # GitHub client, SQLite storage, indexing jobs
│   │   └── main.py         # FastAPI application entrypoint
│   ├── tests/              # Pytest suite
│   └── requirements.txt
├── frontend/
│   ├── src/
│   │   ├── components/     # Sidebar, CodeBlock, MarkdownRenderer
│   │   ├── pages/          # Landing, Dashboard, Connect, Chat, Explorer, Settings
│   │   ├── services/       # Typed API client
│   │   └── types/          # TypeScript API models
│   ├── package.json
│   └── vite.config.ts
├── data/                   # Local persistent FAISS indexes, files, SQLite DB
├── .env.example
└── README.md
```

---

## Setup & Installation

### 1. Configure Environment Variables

Copy `.env.example` to `.env` in the project root:

```powershell
Copy-Item .env.example .env
```

Open `.env` and add your keys:
- `OPENAI_API_KEY`: Required for LLM answer generation (and OpenAI embeddings / RAGAS evaluation).
- `GITHUB_TOKEN` (optional): Increases GitHub API limit from 60 to 5,000 req/hr and enables private repo indexing.

> **Embedding Space Consistency:** By default `EMBEDDING_PROVIDER=auto` selects `text-embedding-3-small` when `OPENAI_API_KEY` is set, or `local` (`BAAI/bge-small-en-v1.5` via FastEmbed) otherwise. Each indexed repository stores its exact embedding provider & model so query embeddings always share the same vector space.

### 2. Backend Setup

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\activate
pip install -r requirements.txt
```

Start the FastAPI backend (recommended on Windows using the venv python directly):

```powershell
.\start-backend.ps1
# or manually:
cd backend
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Swagger UI API documentation is available at: `http://127.0.0.1:8000/docs`

### 3. Frontend Setup

In a second terminal:

```powershell
.\start-frontend.ps1
# or manually:
cd frontend
npm install
npm run dev
```

Or launch both servers together from the project root:

```powershell
.\start.ps1
```

Open the application at: `http://localhost:5173`

---

## API Endpoints

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/health` | Health check and secret/repo status |
| `GET` | `/settings/status` | Safe config, models, and GitHub rate limit |
| `GET` | `/repositories` | List all indexed repositories |
| `POST` | `/repository/index` | Start asynchronous GitHub repository indexing |
| `GET` | `/repository/jobs/{job_id}` | Poll live indexing stage and progress |
| `GET` | `/repository/{repo_id}` | Get repository metadata and metrics |
| `DELETE` | `/repository/{repo_id}` | Remove indexed repository, FAISS index, and chat |
| `GET` | `/repository/{repo_id}/files` | List indexed files and extracted AST symbols |
| `GET` | `/repository/{repo_id}/files/content` | Fetch file source code, symbols, and chunks |
| `POST` | `/search` | Direct hybrid FAISS + BM25 code search |
| `POST` | `/query` | Run LangGraph RAG Q&A with citations |
| `GET` | `/chat/history` | Retrieve persisted conversation history |
| `DELETE` | `/chat/history` | Clear conversation history |
| `POST` | `/evaluate` | Run RAGAS faithfulness & relevancy evaluation |

---

## Production Deployment (Docker, Render, Railway)

This repository includes a multi-stage `Dockerfile` that builds the React frontend (`frontend/dist`) and serves both the SPA and FastAPI REST API from a single container on `${PORT:-8000}`.

### Option A: Render (via `render.yaml`)

1. Push your repository to GitHub.
2. In the Render dashboard, click **New + -> Blueprint** and select this repository.
3. Render automatically reads `render.yaml`, builds `Dockerfile`, and attaches a persistent disk at `/app/data`.
4. Add `OPENAI_API_KEY` (and optional `GITHUB_TOKEN`) in the Render Environment tab.

### Option B: Railway (via `railway.toml`)

1. Click **New Project -> Deploy from GitHub repo** in Railway.
2. Railway automatically detects `Dockerfile` and `railway.toml` (`/health` healthcheck).
3. Add a persistent volume mounted at `/app/data` and set `OPENAI_API_KEY` in Variables.

### Option C: Local Docker Compose

```powershell
docker compose up --build
```

Then open `http://localhost:8000` (UI) and `http://localhost:8000/docs` (Swagger UI).

---

## Sample Questions to Test

1. *"Explain the overall architecture of this repository."*
2. *"Which files handle API requests or routing?"*
3. *"Where is authentication or token validation implemented?"*
4. *"Explain the main entrypoint function and how the application initializes."*
5. *"What happens when a user submits a request?"*
6. *"Find all classes and methods related to database or storage connections."*
