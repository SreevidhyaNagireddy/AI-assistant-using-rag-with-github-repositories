from functools import lru_cache
from typing import List

from langchain_core.embeddings import Embeddings

from app.core.config import get_settings
from app.models.schemas import CodeChunkOut


class EmbeddingConfigError(RuntimeError):
    """Raised when the requested embedding provider cannot be initialized."""


class FastEmbedLangChainAdapter(Embeddings):
    """LangChain-compatible adapter for local FastEmbed ONNX embeddings."""

    def __init__(self, model_name: str) -> None:
        from fastembed import TextEmbedding

        self.model_name = model_name
        self._model = TextEmbedding(model_name=model_name)

    def embed_documents(self, texts: List[str]) -> List[List[float]]:
        if not texts:
            return []
        return [vec.tolist() for vec in self._model.embed(texts, batch_size=32)]

    def embed_query(self, text: str) -> List[float]:
        vecs = list(self._model.query_embed(text))
        return vecs[0].tolist() if vecs else []


@lru_cache(maxsize=4)
def _cached_local_embedder(model_name: str) -> FastEmbedLangChainAdapter:
    return FastEmbedLangChainAdapter(model_name=model_name)


def get_embeddings_client(provider: str, model_name: str) -> Embeddings:
    """
    Return a LangChain Embeddings instance matching the exact provider & model.
    Ensures indexing and querying share the exact same embedding space.
    """
    settings = get_settings()
    norm_provider = (provider or "").strip().lower()

    if norm_provider == "openai":
        if not settings.has_openai_key:
            raise EmbeddingConfigError(
                "OPENAI_API_KEY is not configured in .env, so OpenAI embeddings cannot run. "
                "Add OPENAI_API_KEY to .env or set EMBEDDING_PROVIDER=local."
            )
        from langchain_openai import OpenAIEmbeddings

        return OpenAIEmbeddings(
            model=model_name,
            api_key=settings.openai_api_key.strip(),
        )

    if norm_provider == "local":
        try:
            return _cached_local_embedder(model_name)
        except Exception as exc:
            raise EmbeddingConfigError(
                f"Failed to initialize local embedding model '{model_name}': {exc}"
            ) from exc

    raise EmbeddingConfigError(f"Unsupported embedding provider: {provider}")


def format_chunk_for_embedding(chunk: CodeChunkOut) -> str:
    """Format an AST code chunk with structural metadata for dense retrieval."""
    imports_line = "; ".join(chunk.imports[:8]) if chunk.imports else "none"
    header = (
        f"File: {chunk.file_path}\n"
        f"Language: {chunk.language}\n"
        f"Symbol: {chunk.symbol_kind} {chunk.symbol_name} (lines {chunk.line_start}-{chunk.line_end})\n"
        f"Imports: {imports_line}\n"
    )
    return f"{header}\n{chunk.content}"
