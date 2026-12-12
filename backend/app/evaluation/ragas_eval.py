import math
import time
import uuid
from typing import Any, Dict, List, Optional

from app.core.config import get_settings
from app.models.schemas import EvaluateResponse, EvaluationSampleInput
from app.rag.workflow import CodeRAGWorkflow, MissingOpenAIKeyError
from app.retrieval.embeddings import get_embeddings_client
from app.services.storage_service import StorageService


def _safe_float(val: Any) -> Optional[float]:
    try:
        num = float(val)
        if math.isnan(num) or math.isinf(num):
            return None
        return round(num, 4)
    except (TypeError, ValueError):
        return None


class RagasEvaluator:
    """Runs RAGAS evaluation metrics over real RAG outputs for an indexed repository."""

    def __init__(self, storage: StorageService, rag_workflow: CodeRAGWorkflow) -> None:
        self.storage = storage
        self.rag_workflow = rag_workflow

    @property
    def settings(self):
        return get_settings()

    def _build_default_samples(self, repo_id: str) -> List[EvaluationSampleInput]:
        files = self.storage.get_repository_files(repo_id) or []
        samples: List[EvaluationSampleInput] = [
            EvaluationSampleInput(
                question="What is the overall architecture and primary purpose of this repository?",
                ground_truth=None,
            )
        ]
        # Pick up to 2 concrete symbols from indexed files so evaluation probes real code
        for f in files:
            named_syms = [s for s in f.symbols if s.name not in {"<module>", "<anonymous>"}]
            if named_syms:
                sym = named_syms[0]
                samples.append(
                    EvaluationSampleInput(
                        question=f"Explain what `{sym.name}` in `{f.path}` does and how it is structured.",
                        ground_truth=None,
                    )
                )
            if len(samples) >= 3:
                break
        return samples

    def evaluate(
        self, repo_id: str, samples: Optional[List[EvaluationSampleInput]] = None
    ) -> EvaluateResponse:
        if not self.settings.has_openai_key:
            raise MissingOpenAIKeyError(
                "OPENAI_API_KEY is required in .env to run RAGAS LLM-as-judge evaluation."
            )

        repo = self.storage.get_repository(repo_id)
        if not repo:
            raise ValueError(f"Repository '{repo_id}' not found.")

        eval_samples = samples if samples else self._build_default_samples(repo_id)
        t0 = time.perf_counter()

        questions: List[str] = []
        answers: List[str] = []
        contexts_list: List[List[str]] = []
        references: List[str] = []
        details: List[Dict[str, Any]] = []

        has_ground_truth = all(bool(s.ground_truth and s.ground_truth.strip()) for s in eval_samples)

        for sample in eval_samples:
            resp = self.rag_workflow.run(
                repo_id=repo_id,
                question=sample.question,
                session_id=f"eval-{uuid.uuid4().hex[:8]}",
                top_k=6,
            )
            ctx_snippets = [
                f"{c.file_path} ({c.symbol_name} L{c.line_start}-{c.line_end}):\n{c.snippet}"
                for c in resp.citations
            ]
            questions.append(sample.question)
            answers.append(resp.answer)
            contexts_list.append(ctx_snippets or ["No code context retrieved."])
            if has_ground_truth:
                references.append(sample.ground_truth or "")
            details.append(
                {
                    "question": sample.question,
                    "answer_preview": resp.answer[:280],
                    "citation_count": len(resp.citations),
                    "query_time_ms": resp.query_time_ms,
                    "grounded": resp.grounded,
                }
            )

        from datasets import Dataset
        from langchain_openai import ChatOpenAI
        from ragas import evaluate as ragas_evaluate
        from ragas.embeddings import LangchainEmbeddingsWrapper
        from ragas.llms import LangchainLLMWrapper
        from ragas.metrics import (
            answer_relevancy,
            context_precision,
            context_recall,
            faithfulness,
        )

        judge_llm = LangchainLLMWrapper(
            ChatOpenAI(
                model=self.settings.openai_chat_model,
                temperature=0.0,
                api_key=self.settings.openai_api_key.strip(),
            )
        )
        emb_client = get_embeddings_client(repo.embedding_provider, repo.embedding_model)
        judge_emb = LangchainEmbeddingsWrapper(emb_client)

        ds_payload: Dict[str, Any] = {
            "user_input": questions,
            "response": answers,
            "retrieved_contexts": contexts_list,
        }
        metrics_to_run = [faithfulness, answer_relevancy]
        note = "Evaluated faithfulness and answer_relevancy (provide ground_truth answers to also compute context_precision and context_recall)."
        if has_ground_truth:
            ds_payload["reference"] = references
            metrics_to_run = [faithfulness, answer_relevancy, context_precision, context_recall]
            note = "Evaluated full RAGAS suite including context_precision and context_recall against supplied ground truth."

        dataset = Dataset.from_dict(ds_payload)
        result = ragas_evaluate(
            dataset=dataset,
            metrics=metrics_to_run,
            llm=judge_llm,
            embeddings=judge_emb,
        )

        df = result.to_pandas()
        agg_metrics: Dict[str, Optional[float]] = {}
        for col in ["faithfulness", "answer_relevancy", "context_precision", "context_recall"]:
            if col in df.columns:
                vals = [v for v in df[col].tolist() if _safe_float(v) is not None]
                agg_metrics[col] = round(sum(vals) / len(vals), 4) if vals else None
            else:
                agg_metrics[col] = None

        elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        return EvaluateResponse(
            repo_id=repo_id,
            sample_count=len(eval_samples),
            metrics=agg_metrics,
            details=details,
            evaluation_time_ms=elapsed_ms,
            ragas_used=True,
            note=note,
        )
