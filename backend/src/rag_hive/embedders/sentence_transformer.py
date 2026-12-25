"""Local embeddings through sentence-transformers, BGE-M3 by default (ADR-005).

The library brings PyTorch, several gigabytes on Linux, so it is an optional extra:
`uv sync --extra embeddings`. It is only imported when a model is loaded.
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
from rag_hive.embedders.base import Embedder, EmbedderConfig, embedder_registry

_lock = Lock()
"""Held while a model loads or encodes, so parallel workers load it once and take turns."""


class EmbeddingsNotInstalledError(RuntimeError):
    """The `embeddings` extra is not installed."""


class _Vectors(Protocol):
    """The part of a numpy array used here."""

    def tolist(self) -> list[list[float]]: ...


class _Model(Protocol):
    """The part of `sentence_transformers.SentenceTransformer` used here."""

    def encode_document(
        self,
        inputs: list[str],
        *,
        batch_size: int,
        normalize_embeddings: bool,
        show_progress_bar: bool,
    ) -> _Vectors: ...

    def encode_query(
        self,
        inputs: list[str],
        *,
        batch_size: int,
        normalize_embeddings: bool,
        show_progress_bar: bool,
    ) -> _Vectors: ...

    def get_embedding_dimension(self) -> int | None: ...


class SentenceTransformerConfig(EmbedderConfig):
    """Which model to load and how to run it. The default model comes from `Settings`."""

    model: str = Field(
        default_factory=lambda: get_settings().embedding_model,
        description="Hugging Face model id, `BAAI/bge-m3` by default.",
    )
    batch_size: int = Field(default=16, ge=1)
    normalize: bool = Field(default=True, description="L2-normalize vectors (cosine = dot).")
    device: str | None = Field(default=None, description="`cpu`, `cuda`... None: auto-detect.")


@embedder_registry.register
class SentenceTransformerEmbedder(Embedder):
    """Dense embeddings from a local sentence-transformers model.

    BGE-M3 (the default) returns 1024-dimension vectors and needs no query prefix. The model is
    downloaded on first use and loaded once per process for each (model, device) pair, so
    parallel workers share it. Encoding runs in a worker thread, one batch of texts at a time.
    """

    name = "sentence-transformers"
    config_model = SentenceTransformerConfig
    config: SentenceTransformerConfig

    @classmethod
    def missing(cls) -> str | None:
        """Return how to install sentence-transformers, if it is missing."""
        return missing_extra("sentence_transformers", "embeddings")

    @property
    def dimension(self) -> int:
        """Vector length reported by the loaded model. Loads the model if needed."""
        with _lock:
            dimension = _load_model(self.config.model, self.config.device).get_embedding_dimension()
        if dimension is None:
            msg = f"{self.config.model} does not report the length of its vectors"
            raise ValueError(msg)
        return dimension

    async def embed_documents(self, texts: Sequence[str]) -> list[list[float]]:
        """Embed passages. See `Embedder.embed_documents`."""
        if not texts:
            return []
        return await asyncio.to_thread(self._encode, list(texts), query=False)

    async def embed_query(self, text: str) -> list[float]:
        """Embed a query. See `Embedder.embed_query`."""
        return (await asyncio.to_thread(self._encode, [text], query=True))[0]

    def _encode(self, texts: list[str], *, query: bool) -> list[list[float]]:
        """Encode `texts` in batches, with the model's own query or document prompt."""
        with _lock:
            model = _load_model(self.config.model, self.config.device)
            encode = model.encode_query if query else model.encode_document
            return encode(
                texts,
                batch_size=self.config.batch_size,
                normalize_embeddings=self.config.normalize,
                show_progress_bar=False,
            ).tolist()


@cache
def _load_model(model: str, device: str | None) -> _Model:
    """Load a model, once per process for each (model, device) pair.

    Raises:
        EmbeddingsNotInstalledError: If sentence-transformers is missing.
    """
    try:
        library = importlib.import_module("sentence_transformers")
    except ModuleNotFoundError as error:
        msg = "embeddings need an optional dependency: run `uv sync --extra embeddings`"
        raise EmbeddingsNotInstalledError(msg) from error
    return cast("_Model", library.SentenceTransformer(model, device=device))
