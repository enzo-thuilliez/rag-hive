from pathlib import Path

import pytest
from pydantic import ValidationError

from rag_hive.agents.planner import Plan
from rag_hive.agents.state import WorkflowState
from rag_hive.benchmark.models import PipelineConfig
from rag_hive.core.models import Chunk


def chunk(page: int, page_end: int | None = None) -> Chunk:
    return Chunk(
        id="c1", text="text", page=page, page_end=page_end, element_type="text", parser="fake"
    )


def config(config_id: str) -> PipelineConfig:
    return PipelineConfig(id=config_id, parser="pypdf", chunker="fixed", retriever="bm25")


def test_chunk_ends_on_its_first_page_by_default() -> None:
    assert chunk(4).last_page == 4
    assert chunk(4, 6).last_page == 6


def test_chunk_cannot_end_before_it_starts() -> None:
    with pytest.raises(ValidationError, match="before page 4"):
        chunk(4, 3)


def test_pipeline_without_embeddings_has_no_embedder() -> None:
    assert config("cfg-1").embedder is None


def test_plan_rejects_repeated_config_ids() -> None:
    with pytest.raises(ValidationError, match="repeated: cfg-1"):
        Plan(configs=[config("cfg-1"), config("cfg-2"), config("cfg-1")], rationale="")


@pytest.mark.parametrize(
    ("ks", "token_budgets"), [([0], [2000]), ([], [2000]), ([5], [0]), ([5], [])]
)
def test_cut_offs_and_budgets_must_be_positive(ks: list[int], token_budgets: list[int]) -> None:
    with pytest.raises(ValidationError):
        WorkflowState(
            run_id="r",
            document_id="d",
            pdf_path=Path("d.pdf"),
            ks=ks,
            token_budgets=token_budgets,
        )
