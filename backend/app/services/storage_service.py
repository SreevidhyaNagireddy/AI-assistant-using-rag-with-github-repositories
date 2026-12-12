import json
import shutil
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Dict, Iterator, List, Optional

from app.core.config import get_settings
from app.core.security import sanitize_relative_path, validate_repo_id
from app.models.schemas import (
    ChatMessageOut,
    CodeChunkOut,
    RepoFileInfo,
    RepositorySummary,
    SourceCitation,
    SymbolInfo,
)


class StorageService:
    """SQLite + filesystem persistence for repositories, files, chunks, and chat history."""

    def __init__(self) -> None:
        self.settings = get_settings()
        self._init_db()

    @contextmanager
    def _conn(self) -> Iterator[sqlite3.Connection]:
        conn = sqlite3.connect(str(self.settings.db_path), check_same_thread=False)
        conn.row_factory = sqlite3.Row
        try:
            yield conn
            conn.commit()
        finally:
            conn.close()

    def _init_db(self) -> None:
        with self._conn() as conn:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS repositories (
                    repo_id TEXT PRIMARY KEY,
                    summary_json TEXT NOT NULL,
                    files_json TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                )
                """
            )
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS chat_messages (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    session_id TEXT NOT NULL,
                    repo_id TEXT NOT NULL,
                    role TEXT NOT NULL,
                    content TEXT NOT NULL,
                    citations_json TEXT NOT NULL DEFAULT '[]',
                    query_time_ms REAL,
                    created_at TEXT NOT NULL
                )
                """
            )
            conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_chat_repo_session ON chat_messages (repo_id, session_id, id)"
            )

    def save_repository(
        self,
        summary: RepositorySummary,
        files_info: List[RepoFileInfo],
        file_contents: Dict[str, str],
        chunks: List[CodeChunkOut],
    ) -> None:
        repo_id = validate_repo_id(summary.repo_id)
        repo_dir = self.settings.repos_dir / repo_id
        if repo_dir.exists():
            shutil.rmtree(repo_dir, ignore_errors=True)
        repo_dir.mkdir(parents=True, exist_ok=True)

        # Persist source files safely on disk for Code Explorer
        files_root = repo_dir / "files"
        files_root.mkdir(parents=True, exist_ok=True)
        for rel_path, text in file_contents.items():
            safe_rel = sanitize_relative_path(rel_path)
            target = (files_root / safe_rel).resolve()
            if not str(target).startswith(str(files_root.resolve())):
                continue
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(text, encoding="utf-8", errors="replace")

        # Save chunks JSON per repository for quick symbol/chunk lookup
        chunks_file = repo_dir / "chunks.json"
        chunks_file.write_text(
            json.dumps([c.model_dump() for c in chunks], ensure_ascii=False),
            encoding="utf-8",
        )

        now_iso = datetime.now(timezone.utc).isoformat()
        with self._conn() as conn:
            conn.execute(
                """
                INSERT INTO repositories (repo_id, summary_json, files_json, updated_at)
                VALUES (?, ?, ?, ?)
                ON CONFLICT(repo_id) DO UPDATE SET
                    summary_json = excluded.summary_json,
                    files_json = excluded.files_json,
                    updated_at = excluded.updated_at
                """,
                (
                    repo_id,
                    summary.model_dump_json(),
                    json.dumps([f.model_dump() for f in files_info], ensure_ascii=False),
                    now_iso,
                ),
            )

    def list_repositories(self) -> List[RepositorySummary]:
        with self._conn() as conn:
            rows = conn.execute(
                "SELECT summary_json FROM repositories ORDER BY updated_at DESC"
            ).fetchall()
        return [RepositorySummary.model_validate_json(row["summary_json"]) for row in rows]

    def get_repository(self, repo_id: str) -> Optional[RepositorySummary]:
        safe_id = validate_repo_id(repo_id)
        with self._conn() as conn:
            row = conn.execute(
                "SELECT summary_json FROM repositories WHERE repo_id = ?", (safe_id,)
            ).fetchone()
        if not row:
            return None
        return RepositorySummary.model_validate_json(row["summary_json"])

    def get_repository_files(self, repo_id: str) -> Optional[List[RepoFileInfo]]:
        safe_id = validate_repo_id(repo_id)
        with self._conn() as conn:
            row = conn.execute(
                "SELECT files_json FROM repositories WHERE repo_id = ?", (safe_id,)
            ).fetchone()
        if not row:
            return None
        raw = json.loads(row["files_json"])
        return [RepoFileInfo.model_validate(item) for item in raw]

    def get_file_content(self, repo_id: str, rel_path: str) -> Optional[str]:
        safe_id = validate_repo_id(repo_id)
        safe_rel = sanitize_relative_path(rel_path)
        files_root = (self.settings.repos_dir / safe_id / "files").resolve()
        target = (files_root / safe_rel).resolve()
        if not str(target).startswith(str(files_root)) or not target.is_file():
            return None
        return target.read_text(encoding="utf-8", errors="replace")

    def get_repo_chunks(self, repo_id: str) -> List[CodeChunkOut]:
        safe_id = validate_repo_id(repo_id)
        chunks_file = self.settings.repos_dir / safe_id / "chunks.json"
        if not chunks_file.is_file():
            return []
        raw = json.loads(chunks_file.read_text(encoding="utf-8"))
        return [CodeChunkOut.model_validate(item) for item in raw]

    def delete_repository(self, repo_id: str) -> bool:
        safe_id = validate_repo_id(repo_id)
        existed = self.get_repository(safe_id) is not None
        with self._conn() as conn:
            conn.execute("DELETE FROM repositories WHERE repo_id = ?", (safe_id,))
            conn.execute("DELETE FROM chat_messages WHERE repo_id = ?", (safe_id,))

        repo_dir = self.settings.repos_dir / safe_id
        if repo_dir.exists():
            shutil.rmtree(repo_dir, ignore_errors=True)
        index_dir = self.settings.indexes_dir / safe_id
        if index_dir.exists():
            shutil.rmtree(index_dir, ignore_errors=True)
        return existed

    def add_chat_message(
        self,
        session_id: str,
        repo_id: str,
        role: str,
        content: str,
        citations: Optional[List[SourceCitation]] = None,
        query_time_ms: Optional[float] = None,
    ) -> ChatMessageOut:
        now_iso = datetime.now(timezone.utc).isoformat()
        citations_list = citations or []
        citations_json = json.dumps([c.model_dump() for c in citations_list], ensure_ascii=False)
        with self._conn() as conn:
            cur = conn.execute(
                """
                INSERT INTO chat_messages (session_id, repo_id, role, content, citations_json, query_time_ms, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (session_id, repo_id, role, content, citations_json, query_time_ms, now_iso),
            )
            msg_id = int(cur.lastrowid)
        return ChatMessageOut(
            id=msg_id,
            session_id=session_id,
            repo_id=repo_id,
            role=role,  # type: ignore[arg-type]
            content=content,
            citations=citations_list,
            query_time_ms=query_time_ms,
            created_at=now_iso,
        )

    def get_chat_history(
        self,
        repo_id: Optional[str] = None,
        session_id: Optional[str] = None,
        limit: int = 100,
    ) -> List[ChatMessageOut]:
        clauses: List[str] = []
        params: List[object] = []
        if repo_id:
            clauses.append("repo_id = ?")
            params.append(validate_repo_id(repo_id))
        if session_id:
            clauses.append("session_id = ?")
            params.append(session_id)

        where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        sql = f"""
            SELECT id, session_id, repo_id, role, content, citations_json, query_time_ms, created_at
            FROM chat_messages
            {where_sql}
            ORDER BY id ASC
            LIMIT ?
        """
        params.append(limit)
        with self._conn() as conn:
            rows = conn.execute(sql, tuple(params)).fetchall()

        messages: List[ChatMessageOut] = []
        for row in rows:
            raw_citations = json.loads(row["citations_json"] or "[]")
            messages.append(
                ChatMessageOut(
                    id=row["id"],
                    session_id=row["session_id"],
                    repo_id=row["repo_id"],
                    role=row["role"],
                    content=row["content"],
                    citations=[SourceCitation.model_validate(c) for c in raw_citations],
                    query_time_ms=row["query_time_ms"],
                    created_at=row["created_at"],
                )
            )
        return messages

    def clear_chat_history(
        self, repo_id: Optional[str] = None, session_id: Optional[str] = None
    ) -> int:
        clauses: List[str] = []
        params: List[object] = []
        if repo_id:
            clauses.append("repo_id = ?")
            params.append(validate_repo_id(repo_id))
        if session_id:
            clauses.append("session_id = ?")
            params.append(session_id)

        where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        with self._conn() as conn:
            cur = conn.execute(f"DELETE FROM chat_messages {where_sql}", tuple(params))
            return cur.rowcount
