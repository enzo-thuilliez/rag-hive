"""Scores every offline pipeline on a small invented document.

The committed `scores.json` is what `test_baseline.py` compares with. After a change that is
meant to move the scores, rewrite it from `backend/` and commit it with the change:

    uv run python -m tests.baseline.scores
"""

import asyncio
import hashlib
import json
import math
import re
from collections.abc import Sequence
from pathlib import Path
from statistics import fmean
from tempfile import TemporaryDirectory
from typing import cast
from unittest.mock import patch

import yaml

from rag_hive.benchmark.models import PipelineConfig
from rag_hive.benchmark.pipeline import PipelineRunner
from rag_hive.benchmark.runner import run_grid
from rag_hive.embedders import Embedder, embedder_registry
from rag_hive.evaluation.golden import ExpectedPassage, GoldenQuestion
from rag_hive.evaluation.ranking import metric_names, question_values
from tests.documents import text_at, write_pdf

HERE = Path(__file__).parent
SCORES = HERE / "scores.json"
KS = (1, 3)
TOKEN_BUDGETS = (60, 120)

SMALL = {"size": 40, "overlap": 8}
CHUNKERS = {
    "fixed": SMALL,
    "recursive": SMALL,
    "markdown-header": SMALL,
    "parent-child": {"size": 20, "overlap": 4, "parent_size": 80},
}

type Scores = dict[str, dict[str, float]]
"""Metric values by pipeline."""


class _WordEmbedder(Embedder):
    """Counts the words of a text, each in one of 256 slots: no model, the same everywhere."""

    name = "baseline-words"

    @property
    def dimension(self) -> int:
        return 256

    async def embed_documents(self, texts: Sequence[str]) -> list[list[float]]:
        return [self._embed(text) for text in texts]

    async def embed_query(self, text: str) -> list[float]:
        return self._embed(text)

    def _embed(self, text: str) -> list[float]:
        vector = [0.0] * self.dimension
        for word in re.findall(r"\w+", text.lower()):
            vector[hashlib.sha256(word.encode()).digest()[0]] += 1
        length = math.hypot(*vector) or 1
        return [value / length for value in vector]


def questions() -> list[GoldenQuestion]:
    """Return the questions of `questions.yaml`."""
    items = yaml.safe_load((HERE / "questions.yaml").read_text(encoding="utf-8"))
    return [
        GoldenQuestion(
            id=item["id"],
            document_id="baseline",
            question=item["question"],
            answer="",
            type=item["type"],
            difficulty="medium",
            expected_passages=[
                ExpectedPassage(page=page, text=text) for page, text in item["passages"]
            ],
        )
        for item in items
    ]


def write_document(path: Path) -> Path:
    """Draw `document.txt` as a PDF, one page per block between `---` lines."""
    pages = (HERE / "document.txt").read_text(encoding="utf-8").split("---\n")
    return write_pdf(
        path,
        [
            [
                text_at(10, 20 + 14 * row, line, size=6)
                for row, line in enumerate(page.splitlines())
                if line
            ]
            for page in pages
        ],
    )


async def compute(folder: Path) -> Scores:
    """Score both parsers with every chunker and retriever that needs no model.

    Raises:
        RuntimeError: If a pipeline fails.
    """
    write_document(folder / "document.pdf")
    grid = [
        PipelineConfig(
            id=f"{parser}/{chunker}/{retriever}",
            parser=parser,
            chunker=chunker,
            chunker_options=dict(options),
            embedder=None if retriever == "bm25" else _WordEmbedder.name,
            retriever=retriever,
        )
        for parser in ("pypdf", "pdfplumber")
        for chunker, options in CHUNKERS.items()
        for retriever in ("bm25", "dense", "hybrid")
    ]
    scores: Scores = {}
    # Only here: other tests must not see this embedder.
    classes = {name: embedder_registry.get(name) for name in embedder_registry.names()}
    classes[_WordEmbedder.name] = _WordEmbedder
    with patch.object(embedder_registry, "_classes", classes):
        for config in grid:
            scores[config.id] = await _score(config, folder)
    return scores


async def _score(config: PipelineConfig, folder: Path) -> dict[str, float]:
    """Run one pipeline. Its id is a path, so the runner gets another to name its files."""
    (result,) = await run_grid(
        PipelineRunner(folder / "document.pdf"),
        [config.model_copy(update={"id": "run"})],
        questions(),
        ks=KS,
        token_budgets=TOKEN_BUDGETS,
        raw_dir=folder / "raw",
    )
    if result.scores is None:
        msg = f"{config.id} failed: {result.error}"
        raise RuntimeError(msg)
    return {
        metric: round(fmean(question_values(result.scores, metric)), 4)
        for metric in metric_names(result.scores)
    }


def read_scores() -> Scores:
    """Return the committed scores."""
    return cast("Scores", json.loads(SCORES.read_text(encoding="utf-8")))


def drops(baseline: Scores, current: Scores, tolerance: float) -> list[str]:
    """Describe every score that is missing, or lower than the baseline's by over `tolerance`."""
    found = []
    for pipeline, metrics in baseline.items():
        for metric, before in metrics.items():
            after = current.get(pipeline, {}).get(metric)
            if after is None or after < before - tolerance:
                found.append(f"{pipeline} {metric}: {before} -> {after}")
    return found


if __name__ == "__main__":
    with TemporaryDirectory() as temporary:
        computed = asyncio.run(compute(Path(temporary)))
    SCORES.write_text(json.dumps(computed, indent=2) + "\n", encoding="utf-8")
