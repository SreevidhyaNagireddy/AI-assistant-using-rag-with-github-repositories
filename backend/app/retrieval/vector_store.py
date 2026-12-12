import json
import re
import time
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import numpy as np
import faiss
from rank_bm25 import BM25Okapi

from app.core.config import get_settings
from app.core.security import validate_repo_id
from app.models.schemas import CodeChunkOut, SearchHit
from app.retrieval.embeddings import format_chunk_for_embedding, get_embeddings_client

IDENTIFIER_SPLIT_RE = re.compile(r"[A-Za-z0-9_]+")
CAMEL_SPLIT_RE = re.compile(r"(?<=[a-z0-9])(?=[A-Z])")


class VectorIndexError(RuntimeError):
    """Raised when a FAISS index is missing, empty, or corrupted."""


def tokenize_code(text: str) -> List[str]:
    """Tokenize code and camelCase/snake_case symbols for BM25 keyword retrieval."""
    tokens: List[str] = []
    for raw in IDENTIFIER_SPLIT_RE.findall(text):
        lower_full = raw.lower()
        tokens.append(lower_full)
        # Split snake_case and camelCase parts so `getUserProfile` matches `user` & `profile`
        for snake_part in raw.split("_"):
            if not snake_part:
                continue
            camel_parts = CAMEL_SPLIT_RE.sub(" ", snake_part).split()
            for part in camel_parts:
                lp = part.lower()
                if len(lp) >= 2 and lp != lower_full:
                    tokens.append(lp)
    return tokens


def _normalize_vectors(arr: np.ndarray) -> np.ndarray:
    norms = np.linalg.norm(arr, axis=1, keepdims=True)
    norms = np.where(norms == 0, 1.0, norms)
    return (arr / norms).astype("float32")


class HybridCodeIndex:
    """FAISS dense vector index + BM25 sparse keyword/symbol index with RRF reranking."""

    def __init__(self) -> None:
        self.settings = get_settings()

    def _index_dir(self, repo_id: str) -> Path:
        safe_id = validate_repo_id(repo_id)
        return self.settings.indexes_dir / safe_id

    
    def build_and_save(
        self,
        repo_id: str,
        chunks: List[CodeChunkOut],
        embedding_provider: str,
        embedding_model: str,
    ) -> int:
        if not chunks:
            raise VectorIndexError("Cannot build FAISS index: no code chunks extracted.")

        embedder = get_embeddings_client(embedding_provider, embedding_model)
        idx_dir = self._index_dir(repo_id)
        idx_dir.mkdir(parents=True, exist_ok=True)

        index = None
        dim = 0
        batch_size = 4

        # Generate embeddings and add them directly to FAISS.
        # This avoids storing every embedding in a separate Python list.
        for start in range(0, len(chunks), batch_size):
            batch_chunks = chunks[start : start + batch_size]
            batch_texts = [
                format_chunk_for_embedding(chunk)
                for chunk in batch_chunks
            ]

            vectors = embedder.embed_documents(batch_texts)

            if len(vectors) != len(batch_chunks):
                raise VectorIndexError(
                    "Embedding count mismatch while building FAISS index."
                )

            matrix = np.asarray(vectors, dtype=np.float32)
            matrix = _normalize_vectors(matrix)

            if index is None:
                dim = int(matrix.shape[1])
                index = faiss.IndexFlatIP(dim)

            index.add(matrix)

            del vectors, matrix, batch_texts, batch_chunks

        if index is None or index.ntotal != len(chunks):
            raise VectorIndexError(
                "FAISS index construction was incomplete."
            )

        faiss.write_index(index, str(idx_dir / "code.faiss"))

        (idx_dir / "chunks.json").write_text(
            json.dumps(
                [c.model_dump() for c in chunks],
                ensure_ascii=False,
            ),
            encoding="utf-8",
        )

        (idx_dir / "index_meta.json").write_text(
            json.dumps(
                {
                    "repo_id": repo_id,
                    "embedding_provider": embedding_provider,
                    "embedding_model": embedding_model,
                    "dimension": dim,
                    "chunk_count": len(chunks),
                },
                indent=2,
            ),
            encoding="utf-8",
        )

        return dim


    def search(
        self, repo_id: str, query: str, top_k: int = 8
    ) -> Tuple[List[SearchHit], float]:
        t0 = time.perf_counter()
        idx_dir = self._index_dir(repo_id)
        faiss_path = idx_dir / "code.faiss"
        chunks_path = idx_dir / "chunks.json"
        meta_path = idx_dir / "index_meta.json"

        if not faiss_path.is_file() or not chunks_path.is_file() or not meta_path.is_file():
            raise VectorIndexError(
                f"Vector index not found for repository '{repo_id}'. Please index the repository first."
            )

        meta = json.loads(meta_path.read_text(encoding="utf-8"))
        chunks = [CodeChunkOut.model_validate(item) for item in json.loads(chunks_path.read_text(encoding="utf-8"))]
        if not chunks:
            raise VectorIndexError(f"Index for '{repo_id}' is empty.")

        index = faiss.read_index(str(faiss_path))
        if index.ntotal == 0:
            raise VectorIndexError(f"FAISS index for '{repo_id}' contains 0 vectors.")

        # Use the exact same embedding space stored at indexing time
        embedder = get_embeddings_client(
            meta["embedding_provider"], meta["embedding_model"]
        )
        query_vec = np.array([embedder.embed_query(query)], dtype="float32")
        query_vec = _normalize_vectors(query_vec)

        candidate_k = min(len(chunks), max(top_k * 3, 20))
        scores, indices = index.search(query_vec, candidate_k)

        vec_rank: Dict[int, int] = {}
        vec_scores: Dict[int, float] = {}
        for rank, (idx, score) in enumerate(zip(indices[0], scores[0]), start=1):
            if idx < 0 or idx >= len(chunks):
                continue
            vec_rank[int(idx)] = rank
            vec_scores[int(idx)] = float(score)

        # Sparse BM25 over code + file path + symbol names
        corpus_tokens = [
            tokenize_code(f"{c.file_path} {c.symbol_name} {c.symbol_kind} {c.content}")
            for c in chunks
        ]
        query_tokens = tokenize_code(query)
        bm25_scores: Dict[int, float] = {}
        bm25_rank: Dict[int, int] = {}

        if query_tokens and corpus_tokens:
            bm25 = BM25Okapi(corpus_tokens)
            raw_bm25 = bm25.get_scores(query_tokens)
            ranked_bm25 = sorted(
                [(i, float(s)) for i, s in enumerate(raw_bm25) if s > 0.0],
                key=lambda x: x[1],
                reverse=True,
            )[:candidate_k]
            max_b = ranked_bm25[0][1] if ranked_bm25 else 1.0
            for rank, (idx, val) in enumerate(ranked_bm25, start=1):
                bm25_rank[idx] = rank
                bm25_scores[idx] = val / max_b if max_b > 0 else 0.0

        # Reciprocal Rank Fusion + exact filename/symbol boost
        query_lower = query.lower()
        rrf_k = 60.0
        candidate_indices = set(vec_rank.keys()) | set(bm25_rank.keys())

        scored_hits: List[Tuple[float, int, str]] = []
        for idx in candidate_indices:
            chunk = chunks[idx]
            rrf = 0.0
            reasons: List[str] = []

            if idx in vec_rank:
                rrf += 1.0 / (rrf_k + vec_rank[idx])
                reasons.append("FAISS semantic")
            if idx in bm25_rank:
                rrf += 0.9 / (rrf_k + bm25_rank[idx])
                reasons.append("BM25 keyword")

            # Exact symbol / filename boost for queries naming functions or files
            sym_lower = chunk.symbol_name.lower()
            file_name_lower = chunk.file_path.lower().rsplit("/", 1)[-1]
            if sym_lower not in {"<module>", "<anonymous>"} and len(sym_lower) >= 3 and sym_lower in query_lower:
                rrf += 0.025
                reasons.append("exact symbol match")
            elif file_name_lower in query_lower or chunk.file_path.lower() in query_lower:
                rrf += 0.02
                reasons.append("filename match")

            scored_hits.append((rrf, idx, " + ".join(reasons)))

        scored_hits.sort(key=lambda x: x[0], reverse=True)
        top_hits = scored_hits[:top_k]

        max_rrf = top_hits[0][0] if top_hits else 1.0
        results: List[SearchHit] = []
        for rrf, idx, reason in top_hits:
            c = chunks[idx]
            results.append(
                SearchHit(
                    chunk_id=c.chunk_id,
                    file_path=c.file_path,
                    language=c.language,
                    symbol_name=c.symbol_name,
                    symbol_kind=c.symbol_kind,
                    line_start=c.line_start,
                    line_end=c.line_end,
                    content=c.content,
                    vector_score=round(vec_scores.get(idx, 0.0), 4),
                    bm25_score=round(bm25_scores.get(idx, 0.0), 4),
                    rerank_score=round(rrf / max_rrf if max_rrf > 0 else 0.0, 4),
                    match_reason=reason,
                )
            )

        elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        return results, elapsed_ms
