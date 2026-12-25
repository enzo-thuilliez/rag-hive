"""ColPali retriever: compares the query with images of the pages (ADR-005, ADR-012).

The models run locally with transformers, which the `embeddings` extra installs. It is only
imported when a model is loaded, and downloads the model on first use.
"""

import asyncio
import importlib
import io
from collections.abc import Iterator, Mapping, Sequence
from functools import cache
from threading import Lock
from typing import ClassVar, Protocol, Self, cast

from PIL import Image
from pydantic import Field

from rag_hive.config import get_settings
from rag_hive.core.component import missing_extra
from rag_hive.core.models import Chunk, ScoredChunk
from rag_hive.retrievers.base import Retriever, RetrieverConfig, retriever_registry

_lock = Lock()
"""Held while a model loads or runs, so parallel workers load it once and take turns."""


class PageImageModelNotInstalledError(RuntimeError):
    """The `embeddings` extra is not installed."""


type _Numbers = list[float]
"""Named here because `_Tensor` has a method called `float`."""


class _Tensor(Protocol):
    """The part of a torch tensor used here."""

    def __iter__(self) -> Iterator["_Tensor"]: ...

    def __getitem__(self, index: int) -> "_Tensor": ...

    def cpu(self) -> Self: ...

    def float(self) -> Self: ...

    def tolist(self) -> _Numbers: ...


class _Inputs(Protocol):
    """What a processor prepares for the model."""

    def to(self, device: object) -> Mapping[str, _Tensor]: ...


class _Output(Protocol):
    """What the model returns: one vector per patch or word."""

    embeddings: _Tensor


class _Processor(Protocol):
    """The part of a ColPali processor used here."""

    def process_images(self, images: list[Image.Image], *, return_tensors: str) -> _Inputs: ...

    def process_queries(self, text: list[str], *, return_tensors: str) -> _Inputs: ...

    def score_retrieval(
        self, query_embeddings: list[_Tensor], passage_embeddings: list[_Tensor]
    ) -> _Tensor: ...


class _Model(Protocol):
    """The part of a ColPali model used here."""

    device: object

    def __call__(self, **inputs: _Tensor) -> _Output: ...


class ColPaliConfig(RetrieverConfig):
    """Which model to load and how to run it. The default model comes from `Settings`."""

    model: str = Field(
        default_factory=lambda: get_settings().page_image_model,
        description="Hugging Face model id: ColPali, ColQwen2 or ColModernVBert.",
    )
    batch_size: int = Field(default=2, ge=1, description="Pages read at once.")
    device: str = Field(default="auto", description="`cpu`, `cuda`, or `auto` to choose.")


@retriever_registry.register
class ColPaliRetriever(Retriever):
    """Searches images of the pages with a vision model, so tables, charts and layout count.

    Every word of the query is compared with every patch of a page, and its best matches add up
    to the page's score. Very slow without a GPU. The text of a result still comes from the
    parser, so a page where the parser finds no text can't be returned.
    """

    name = "colpali"
    config_model = ColPaliConfig
    config: ColPaliConfig
    uses_page_images: ClassVar[bool] = True

    @classmethod
    def missing(cls) -> str | None:
        """Return how to install transformers, if it is missing."""
        return missing_extra("transformers", "embeddings")

    def __init__(self, config: ColPaliConfig | None = None) -> None:
        """Start with an empty index."""
        super().__init__(config)
        self._images: Mapping[int, bytes] = {}
        self._chunks: list[Chunk] = []
        self._pages: list[_Tensor] = []

    def set_page_images(self, images: Mapping[int, bytes]) -> None:
        """Keep the images until `index`. See `Retriever.set_page_images`."""
        self._images = images

    async def index(
        self, chunks: Sequence[Chunk], vectors: Sequence[Sequence[float]] | None = None
    ) -> None:
        """Read the image of each chunk's page. See `Retriever.index`.

        Raises:
            ValueError: If a chunk spans several pages, or its page has no image.
        """
        del vectors
        for chunk in chunks:
            if chunk.last_page != chunk.page:
                msg = f"chunk {chunk.id} spans several pages: colpali needs the `page` chunker"
                raise ValueError(msg)
            if chunk.page not in self._images:
                msg = f"no image of page {chunk.page}: call `set_page_images` before `index`"
                raise ValueError(msg)
        for start in range(0, len(chunks), self.config.batch_size):
            batch = chunks[start : start + self.config.batch_size]
            images = [self._images[chunk.page] for chunk in batch]
            self._pages += await asyncio.to_thread(self._read_pages, images)
            self._chunks += batch
        self._images = {}

    async def search(
        self, query: str, k: int, query_vector: Sequence[float] | None = None
    ) -> list[ScoredChunk]:
        """Return the `k` best pages. See `Retriever.search`. Ties keep the index order."""
        del query_vector
        if not self._chunks:
            return []
        scores = await asyncio.to_thread(self._score, query)
        hits = [
            ScoredChunk(chunk=chunk, score=score)
            for chunk, score in zip(self._chunks, scores, strict=True)
        ]
        return sorted(hits, key=lambda hit: -hit.score)[: max(k, 0)]

    def _read_pages(self, images: list[bytes]) -> list[_Tensor]:
        """Return the vectors of each page."""
        opened = [Image.open(io.BytesIO(image)).convert("RGB") for image in images]
        with _lock:
            processor, model = _load_model(self.config.model, self.config.device)
            inputs = processor.process_images(opened, return_tensors="pt")
            return _embed(model, inputs)

    def _score(self, query: str) -> list[float]:
        """Return the score of every page."""
        with _lock:
            processor, model = _load_model(self.config.model, self.config.device)
            words = _embed(model, processor.process_queries([query], return_tensors="pt"))
            return processor.score_retrieval(words, self._pages)[0].tolist()


def _embed(model: _Model, inputs: _Inputs) -> list[_Tensor]:
    """Run the model without gradients. Vectors are kept in main memory."""
    torch = importlib.import_module("torch")
    with torch.inference_mode():
        return list(model(**inputs.to(model.device)).embeddings.float().cpu())


@cache
def _load_model(name: str, device: str) -> tuple[_Processor, _Model]:
    """Load a model and its processor, once per process for each (name, device) pair.

    Raises:
        PageImageModelNotInstalledError: If transformers is missing.
    """
    try:
        transformers = importlib.import_module("transformers")
    except ModuleNotFoundError as error:
        msg = "colpali needs an optional dependency: run `uv sync --extra embeddings`"
        raise PageImageModelNotInstalledError(msg) from error
    # transformers files these models under "pre-training", whatever their family.
    model = transformers.AutoModelForPreTraining.from_pretrained(name, device_map=device)
    processor = transformers.AutoProcessor.from_pretrained(name)
    return cast("_Processor", processor), cast("_Model", model.eval())
