"""Local cross-encoder through sentence-transformers, BGE reranker v2 M3 by default (ADR-005).

It needs the `embeddings` extra, like the embedder. The library is only imported when a model is
loaded.
"""

import asyncio
import importlib
from collections.abc import Sequence
from functools import cache
from threading import Lock
from typing import Protocol, cast

from pydantic import Field

from rag_hive.config import get_settings
from rag_hive.core.component import missing_extra
from rag_hive.core.models import ScoredChunk
from rag_hive.rerankers.base import Reranker, RerankerConfig, reranker_registry

_lock = Lock()
"""Held while a model loads or scores, so parallel workers load it once and take turns."""


class RerankerNotInstalledError(RuntimeError):
    """The `embeddings` extra is not installed."""


class _Scores(Protocol):
    """The part of a numpy array used here."""

    def tolist(self) -> list[float]: ...


class _Model(Protocol):
    """The part of `sentence_transformers.CrossEncoder` used here."""

    def predict(
        self, inputs: list[tuple[str, str]], *, batch_size: int, show_progress_bar: bool
    ) -> _Scores: ...


class CrossEncoderConfig(RerankerConfig):
    """Which model to load and how to run it. The default model comes from `Settings`."""

    model: str = Field(
        default_factory=lambda: get_settings().reranker_model,
        description="Hugging Face model id, `BAAI/bge-reranker-v2-m3` by default.",
    )
    batch_size: int = Field(default=16, ge=1)
    device: str | None = Field(default=None, description="`cpu`, `cuda`... None: auto-detect.")


@reranker_registry.register
class CrossEncoderReranker(Reranker):
    """Reads the query and each chunk together, which is slower but finer than comparing vectors.

    The model is downloaded on first use and loaded once per process for each (model, device)
    pair. Scoring runs in a worker thread.
    """

    name = "cross-encoder"
    config_model = CrossEncoderConfig
    config: CrossEncoderConfig

    @classmethod
    def missing(cls) -> str | None:
        """Return how to install sentence-transformers, if it is missing."""
        return missing_extra("sentence_transformers", "embeddings")

    async def rerank(self, query: str, hits: Sequence[ScoredChunk]) -> list[ScoredChunk]:
        """Sort `hits` by the model's score. See `Reranker.rerank`."""
        if not hits:
            return []
        scores = await asyncio.to_thread(self._score, [(query, hit.chunk.text) for hit in hits])
        rescored = [
            ScoredChunk(chunk=hit.chunk, score=score)
            for hit, score in zip(hits, scores, strict=True)
        ]
        return sorted(rescored, key=lambda hit: -hit.score)

    def _score(self, pairs: list[tuple[str, str]]) -> list[float]:
        """Return the model's score for each (query, text) pair."""
        with _lock:
            model = _load_model(self.config.model, self.config.device)
            return model.predict(
                pairs, batch_size=self.config.batch_size, show_progress_bar=False
            ).tolist()


@cache
def _load_model(model: str, device: str | None) -> _Model:
    """Load a model, once per process for each (model, device) pair.

    Raises:
        RerankerNotInstalledError: If sentence-transformers is missing.
    """
    try:
        library = importlib.import_module("sentence_transformers")
    except ModuleNotFoundError as error:
        msg = "the cross-encoder needs an optional dependency: run `uv sync --extra embeddings`"
        raise RerankerNotInstalledError(msg) from error
    return cast("_Model", library.CrossEncoder(model, device=device))
